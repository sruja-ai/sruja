import { firebaseAuth, firebaseAuthIs, type SignedIn } from '../io/firebaseAuth.ts'
import { shareFetchIs, shareServiceIs, type MyShare, type Watching } from '../io/share.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { jsxDEV } from 'react/jsx-dev-runtime'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { label, panelTest, type Control } from '../testing/panelTest.ts'
import { githubSignInIs } from '../io/githubSignIn.ts'
import { signInErrorFor } from '../io/signInErrorFor.ts'
import { useUi } from '../state/ui.ts'
import { MyLinks } from './MyLinks.tsx'
import { clearSignInRefusal } from './signInRefusal.ts'

// The hook harness has one shared set of slots. RestrictedList has its own account-scoped tests.
vi.mock('./RestrictedShare.tsx', () => ({ RestrictedList: () => null }))
vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  ...(await import('../testing/panelTest.ts')).panelReactHooks(() => panel.slots(), { callback: true }),
}))

const panel = panelTest(() => renderToStaticMarkup(<MyLinks />))
const { draw, click, button } = panel

function rowButton(name: string, action: string) {
  const row = vi.mocked(jsxDEV).mock.calls
    .filter(([tag]) => tag === 'li')
    .map(([, props]) => props as { children: ReactNode[] })
    .find(({ children }) => label(children[0]) === name)
  const button = row?.children.find((child) => label(child) === action)
  if (!button || typeof button !== 'object' || !('props' in button)) throw new Error(`Missing ${action} for ${name}`)
  return button.props as Control
}

const originalAuth = firebaseAuth()
const account = { uid: 'owner', email: null, hd: 'example.com' }
const date = '2027-04-01T00:00:00.000Z'
const team: MyShare = { id: 'abcdefghijklmnop', title: 'Team orders', mode: 'team', expiresAt: date, updatedAt: date }
const anyone: MyShare = { ...team, id: 'bbcdefghijklmnop', title: '', mode: 'link', expiresAt: '' }
const watched: Watching = {
  id: 'cbcdefghijklmnop', title: '', latestVersion: 3, lastSeenVersion: 2, publishedAt: date, summary: '',
}
let who: SignedIn | null
const listeners = new Set<(next: SignedIn | null) => void>()
let shares: MyShare[]
let watching: Watching[]
let refusal: string | null
/** Whether the service finds the sign-in too old. */
let expired: boolean
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
const token = vi.fn<() => Promise<string | null>>()
const signIn = vi.fn<() => Promise<SignedIn | null>>()
const signInGithub = vi.fn<() => Promise<SignedIn | null>>()
const signOut = vi.fn<() => Promise<void>>()

function changeAccount(next: SignedIn | null) {
  who = next
  for (const listen of [...listeners]) listen(next)
}

const request = vi.fn<typeof fetch>(async (url, init) => {
  const path = new URL(String(url)).pathname
  if (expired && path.startsWith('/me/')) return Response.json({ error: 'word' }, { status: 401 })
  if (path === '/me/shares') return refusal === path ? Response.json({}, { status: 503 }) : Response.json({ shares })
  if (path === '/me/watching') {
    return refusal === path ? Response.json({ error: 'team' }, { status: 403 }) : Response.json({ watching })
  }
  if (init?.method === 'DELETE') {
    if (refusal === path) return Response.json({ error: 'word' }, { status: 403 })
    if (path === `/s/${watched.id}/watch`) watching = []
    else shares = shares.filter((row) => `/s/${row.id}` !== path)
    return new Response(null, { status: 204 })
  }
  throw new Error(`Unexpected request ${path}`)
})

beforeEach(() => {
  githubSignInIs(false)
  panel.reset()
  who = account
  shares = [team, anyone]
  watching = [watched]
  refusal = null
  expired = false
  request.mockClear()
  token.mockReset().mockResolvedValue('token')
  signIn.mockReset().mockImplementation(async () => {
    changeAccount(account)
    return account
  })
  signOut.mockReset().mockImplementation(async () => changeAccount(null))
  firebaseAuthIs({
    ...originalAuth, available: true, current: () => who, idToken: token, signInWithGoogle: signIn, signInWithGithub: signInGithub,
    signOut,
    whenChanged: (heard) => {
      listeners.add(heard)
      return () => { listeners.delete(heard) }
    },
  })
  shareServiceIs('https://share.example')
  shareFetchIs(request)
  useUi.setState({ linkSettings: null, library: true, sharing: true })
})

afterEach(() => {
  githubSignInIs(null)
  clearSignInRefusal()
  listeners.clear()
  panel.dispose()
  vi.restoreAllMocks()
  firebaseAuthIs(originalAuth)
  shareServiceIs(null)
  shareFetchIs(fetch)
})

it('signs in, opens settings for a titleless link, and clears the lists on sign-out', async () => {
  who = null
  expect(draw()).toContain('Sign in to see the links')
  click('Sign in with Google')
  await vi.waitFor(() => expect(draw()).toContain('Team orders'))
  expect(draw()).toContain('Signed in as owner')
  rowButton(anyone.id, 'Link settings').onClick()
  expect(useUi.getState().linkSettings).toEqual({
    id: anyone.id, mode: 'link', title: anyone.id, expiresAt: '',
  })

  click('Sign out')
  await vi.waitFor(() => expect(draw()).toContain('Sign in to see the links'))
  expect(draw()).not.toContain('Team orders')
  expect(draw()).not.toContain(watched.id)
})

it.each([team, anyone, watched])('keeps link $id after a refusal and removes it on retry', async (row) => {
  const name = row.title || row.id
  const path = `/s/${row.id}${row === watched ? '/watch' : ''}`
  refusal = path
  draw()
  await vi.waitFor(() => expect(draw()).toContain(name))
  const stop = () => rowButton(name, 'Stop').onClick()

  token.mockResolvedValue(null)
  stop()
  await settle()
  expect(request.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false)
  expect(draw()).toContain(name)

  token.mockResolvedValue('token')
  stop()
  await vi.waitFor(() => expect(draw()).toContain('would not take this one away'))
  expect(draw()).toContain(name)

  refusal = null
  stop()
  await vi.waitFor(() => expect(draw()).not.toContain(name))
  expect(draw()).not.toContain('would not take this one away')
  expect(request.mock.calls.filter(([, init]) => init?.method === 'DELETE').map(([url]) => new URL(String(url)).pathname))
    .toEqual([path, path])
})

it('shows a refused Workspace retry, re-enables the button, and recovers on the next try', async () => {
  const unconfirmed = { ...account, hd: null, sessionFailed: true } as const
  who = unconfirmed
  let finish!: (next: SignedIn) => void
  signIn.mockReturnValueOnce(new Promise((resolve) => { finish = resolve }))
  draw()
  await vi.waitFor(() => expect(draw()).toContain('Team orders'))

  expect(click('Try again')).toContain('Trying…')
  expect(button('Trying…').disabled).toBe(true)
  finish(unconfirmed)
  await vi.waitFor(() => expect(draw()).toContain('still could not be confirmed'))
  expect(button('Try again').disabled).toBe(false)

  click('Try again')
  await vi.waitFor(() => {
    const html = draw()
    expect(html).toContain('Workspace example.com')
    expect(html).not.toContain('could not be confirmed')
    expect(html).toContain('Team orders')
  })
})

it('discards a list response that arrives after the account signs out', async () => {
  let respond!: (response: Response) => void
  request.mockReturnValueOnce(new Promise((resolve) => { respond = resolve }))
  draw()
  await vi.waitFor(() => expect(request).toHaveBeenCalledOnce())
  changeAccount(null)
  expect(draw()).toContain('Sign in to see the links')
  respond(Response.json({ shares: [team] }))
  await settle()

  shares = []
  watching = []
  request.mockReturnValueOnce(new Promise((resolve) => { respond = resolve }))
  changeAccount(account)
  expect(draw()).toContain('No links yet')
  expect(draw()).not.toContain('Team orders')
  expect(draw()).not.toContain(watched.id)
  respond(Response.json({ shares }))
  await settle()
})

it('keeps owned links usable when Watching is unavailable and opens a watched row after refresh', async () => {
  refusal = '/me/watching'
  draw()
  await vi.waitFor(() => expect(draw()).toContain('This team link is for one Workspace'))
  expect(draw()).toContain('Team orders')

  refusal = null
  changeAccount({ ...account })
  draw()
  await vi.waitFor(() => expect(draw()).toContain('A version you have not seen'))
  expect(draw()).not.toContain('This team link is for one Workspace')

  const open = vi.spyOn(useDiagrams.getState(), 'openShared').mockResolvedValue(undefined)
  click(watched.id)
  expect(useUi.getState().library).toBe(false)
  expect(useUi.getState().sharing).toBe(false)
  expect(open).toHaveBeenCalledWith({ id: watched.id, key: null }, expect.any(Function))
})

it('asks for a new sign-in when this one is too old, and never says there are no links', async () => {
  expired = true
  draw()
  await vi.waitFor(() => expect(draw()).toContain('Your sign-in is too old to show your links.'))
  expect(draw()).not.toContain('No links yet')
  expect(draw()).not.toContain('Nothing watched yet')

  signIn.mockImplementation(async () => {
    expired = false
    changeAccount({ ...account })
    return who
  })
  click('Sign in again')
  await vi.waitFor(() => expect(draw()).toContain('Team orders'))
  expect(draw()).not.toContain('too old')
})

it('says when the links could not be loaded because the sign-in could not be refreshed', async () => {
  token.mockRejectedValue(new Error('offline'))
  draw()
  await vi.waitFor(() => expect(draw()).toContain('Your links could not be loaded.'))
  expect(draw()).not.toContain('No links yet')
  expect(draw()).not.toContain('Nothing watched yet')
})

it('says when the links could not be loaded, rather than that there are none', async () => {
  refusal = '/me/shares'
  draw()
  await vi.waitFor(() => expect(draw()).toContain('Your links could not be loaded.'))
  expect(draw()).not.toContain('No links yet')
})

it('says when a sign-out does not go through, keeps the links, and clears them on the next try', async () => {
  let refuse!: (error: Error) => void
  signOut.mockReturnValueOnce(new Promise((_, reject) => { refuse = reject }))
  draw()
  await vi.waitFor(() => expect(draw()).toContain('Team orders'))

  expect(click('Sign out')).toContain('Signing out…')
  button('Signing out…').onClick()
  expect(signOut).toHaveBeenCalledOnce()
  refuse(new Error('storage'))
  await vi.waitFor(() => expect(draw()).toMatch(/role="alert"[^>]*>Could not sign you out/))
  expect(draw()).toContain('Team orders')

  click('Sign out')
  await vi.waitFor(() => expect(draw()).toContain('Sign in to see the links'))
  expect(draw()).not.toContain('Team orders')
  expect(draw()).not.toContain('Could not sign you out')
})

it('explains a blocked window when the Workspace is tried again', async () => {
  who = { ...account, hd: null, sessionFailed: true }
  signIn.mockRejectedValueOnce(signInErrorFor('popup-blocked', 'google'))
  draw()
  click('Try again')
  await vi.waitFor(() => expect(draw()).toMatch(/role="alert"[^>]*>Your browser blocked/))
  expect(button('Try again').disabled).toBe(false)
})

it('names a GitHub account, and tries that one again', async () => {
  const github = { uid: 'owner', email: null, hd: null, provider: 'github', sessionFailed: true } as const
  who = github
  signInGithub.mockImplementation(async () => {
    changeAccount({ ...github, email: 'ana@mail.example', sessionFailed: undefined, personalGithub: true })
    return who
  })
  const html = draw()
  expect(html).toContain('Signed in with GitHub<')
  expect(html).toContain('could not confirm your GitHub account')
  click('Try again')
  await vi.waitFor(() => expect(draw()).toContain('Signed in with GitHub as ana@mail.example'))
  expect(draw()).not.toContain('could not confirm')
  expect(signIn).not.toHaveBeenCalled()
})

it('keeps the reason on show when a GitHub account is signed out during Try again', async () => {
  who = { uid: 'owner', email: null, hd: null, provider: 'github', sessionFailed: true }
  signInGithub.mockImplementation(async () => {
    changeAccount(null)
    throw signInErrorFor('unverified-email', 'github')
  })
  draw()
  click('Try again')
  await vi.waitFor(() => {
    const html = draw()
    expect(html).toContain('Sign in to see the links')
    expect(html).toMatch(/role="alert"[^>]*>GitHub has not verified/)
  })
})

it('does not report a sign-in error when the sign-in worked and only the links could not be read', async () => {
  who = { ...account, hd: null, sessionFailed: true }
  draw()
  await settle()
  signIn.mockResolvedValueOnce(who)
  token.mockRejectedValueOnce(new Error('offline'))
  click('Try again')
  await vi.waitFor(() => expect(draw()).toContain('We tried again, and the Workspace still could not be confirmed.'))
  expect(draw()).not.toContain('Could not sign you in')
})

const github: SignedIn = { ...account, hd: null, provider: 'github', personalGithub: true }

it.each([['Google to GitHub', account, github], ['GitHub to Google', github, account]])('does not bring the lists back when a refresh after an unwatch ends after a switch from %s', async (_label, before, after) => {
  who = before
  watching = [watched, { ...watched, id: 'dbcdefghijklmnop' }]
  draw()
  await vi.waitFor(() => expect(draw()).toContain('Team orders'))
  const row = request.getMockImplementation()!
  let answer: () => void = () => {}
  request.mockImplementation(async (url, init) => {
    const response = await row(url, init)
    // Only the refresh of the first sign-in waits.
    if (String(url).endsWith('/me/shares') && who === before) await new Promise<void>((resolve) => { answer = resolve })
    return response
  })
  try {
    rowButton(watched.id, 'Stop').onClick()
    await vi.waitFor(() => expect(request.mock.calls.filter(([url]) => String(url).endsWith('/me/shares'))).toHaveLength(2))
    shares = []
    watching = []
    changeAccount(after)
    draw()
    await settle()
    answer()
    await settle()
    expect(draw()).toContain('No links yet')
    expect(draw()).not.toContain('dbcdefghijklmnop')
  } finally {
    request.mockImplementation(row)
  }
})

it('names no provider and offers no sign-in to repeat when the account could not be read', () => {
  who = { ...account, hd: null, provider: 'unknown', sessionFailed: true }
  expect(draw()).toContain('Check your connection, then reload the page.')
  expect(draw()).not.toMatch(/GitHub|Workspace just now|Try again/)
})
