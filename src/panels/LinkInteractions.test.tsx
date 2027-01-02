import type { DependencyList, EffectCallback, ReactNode } from 'react'
import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { firebaseAuth, ownerOf, firebaseAuthIs } from '../io/firebaseAuth.ts'
import { shareFetchIs, shareServiceIs } from '../io/share.ts'
import { noteShare, shareOf } from '../io/shareRecords.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { originOf, setOrigin, setTeamLinkRecord } from '../state/teamLinks.ts'
import { LinkSettingsBody, type LinkSettingsRow } from './LinkSettings.tsx'
import { hookSlots } from '../testing/hookSlots.ts'
import type { LinkAccess } from '../io/linkAccess.ts'
import { worksUntil } from './share.ts'

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

// Like the map interaction tests, draw with React and press the emitted JSX controls.
// Retain LinkSettings' hook slots between draws and run only its effects after each draw.
let active: ReturnType<typeof hookSlots> | undefined
vi.mock('react', async (original) => {
  const react = await original<typeof import('react')>()
  return {
    ...react,
    useState: (initial: unknown) => active ? active.state(initial) : react.useState(initial),
    useRef: (initial: unknown) => active ? active.slot(() => ({ current: initial })) : react.useRef(initial),
    useCallback: <T extends (...args: never[]) => unknown>(callback: T, deps: DependencyList) =>
      active ? active.memo(callback, deps) : react.useCallback(callback, deps),
    useEffect: (effect: EffectCallback, deps?: DependencyList) => {
      if (active) active.effect(effect, deps)
      else react.useEffect(effect, deps)
    },
  }
})

const row: LinkSettingsRow = { id: 'abcdefghijklmnop', mode: 'team', title: 'Orders', expiresAt: '2090-03-01T00:00:00.000Z' }
const path = '/s/' + row.id
const service = 'https://share.example'
const teamUrl = 'https://sruja.test/?view=compact#s=' + row.id
const diagram = 'diagram-one'
const who = { uid: 'ana', email: 'ana@work.example', hd: 'work.example' }
const owner: LinkAccess = { part: 'owner', owned: { audience: 'workspace', readers: [], publishers: [], changes: [] } }
const originalAuth = firebaseAuth()
const originalDiagram = useDiagrams.getState().id
const disposals: (() => void)[] = []
const json = (body: unknown, status = 200) => Response.json(body, { status })

function pendingResponse() {
  let resolve!: (response: Response) => void
  const promise = new Promise<Response>((done) => { resolve = done })
  return { promise, resolve }
}

// Give the fetch, JSON parsing and state callbacks a turn after resolving a held response.
const settle = () => new Promise<void>((done) => setTimeout(done, 0))

type Control = {
  id?: string
  children?: ReactNode
  value?: string | number
  disabled?: boolean
  onClick: () => void
  onChange: (event: { target: { value: string } }) => void
  onFocus: (event: { currentTarget: { select: () => void } }) => void
}

function settings(initial = row, access: LinkAccess | null = null) {
  const hooks = hookSlots()
  const onClose = vi.fn()
  disposals.push(hooks.dispose)
  const draw = (current = initial) => {
    vi.mocked(jsxDEV).mockClear()
    function Sheet() {
      hooks.reset()
      active = hooks
      try {
        return LinkSettingsBody({ row: current, onClose, access: { uid: firebaseAuth().current()?.uid ?? null, signIn: ownerOf(firebaseAuth().current()), access, busy: false, trouble: null, retryable: false, change: () => {}, retry: () => {} } })
      } finally {
        active = undefined
      }
    }
    const markup = renderToStaticMarkup(<Sheet />)
    hooks.commit()
    return markup
  }
  const control = (type: string, name: string) => {
    const props = vi.mocked(jsxDEV).mock.calls
      .filter(([tag]) => tag === type)
      .map(([, value]) => value as Control)
      .find((item) => item.id === name || item.children === name ||
        (Array.isArray(item.children) && item.children.includes(name)))
    if (!props) throw new Error(`Missing ${type} ${name}`)
    return props
  }
  const button = (name: string) => control('button', name)
  const click = (name: string) => {
    const pressed = button(name)
    expect(pressed.disabled).not.toBe(true)
    pressed.onClick()
    return draw()
  }
  return { draw, control, button, click, onClose }
}

function signIn(token: string | null = 'test-token') {
  const idToken = vi.fn(async () => token)
  firebaseAuthIs({ ...originalAuth, available: true, current: () => who, idToken })
  return idToken
}

function stubService(answer: (method: string, path: string, init?: RequestInit) => Response | Promise<Response>) {
  const request = vi.fn<typeof fetch>(async (url, init) => answer(init?.method ?? 'GET', new URL(String(url)).pathname, init))
  shareFetchIs(request)
  return request
}

function ownerRecord() {
  setTeamLinkRecord(row.id, {
    version: 4, note: '', summary: '', diagramJson: '{}', publishedAt: row.expiresAt, title: 'Saved title', days: 30,
  })
}

beforeEach(() => {
  const entries = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => void entries.set(key, value),
    removeItem: (key: string) => void entries.delete(key),
  })
  vi.stubGlobal('window', { location: { href: 'https://sruja.test/?diagram=private&view=compact' } })
  useDiagrams.setState({ id: diagram })
  firebaseAuthIs({ ...originalAuth, available: false })
  shareServiceIs(service)
  stubService(() => json({ error: 'none' }, 404))
})

afterEach(() => {
  for (const dispose of disposals.splice(0)) dispose()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  firebaseAuthIs(originalAuth)
  shareServiceIs(null)
  shareFetchIs(fetch)
  useDiagrams.setState({ id: originalDiagram })
})

it('asks before stopping a team link and cancels without sending a stop request', () => {
  const request = stubService(() => json(null))
  signIn()
  const sheet = settings(row, owner)
  sheet.draw()
  expect(sheet.click('Stop sharing')).toContain('Stop this team link?')
  const kept = sheet.click('Keep it')
  expect(kept).toContain('Stop sharing')
  expect(kept).not.toContain('Stop this team link?')
  expect(request).not.toHaveBeenCalled()
  expect(sheet.onClose).not.toHaveBeenCalled()
})

it('selects the team URL, recovers from a clipboard refusal and resets the copied state', async () => {
  vi.useFakeTimers()
  const writeText = vi.fn<(text: string) => Promise<void>>().mockRejectedValueOnce(new Error('denied')).mockResolvedValue(undefined)
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  const sheet = settings()
  sheet.draw()
  const select = vi.fn()
  expect(sheet.draw()).not.toContain('settings-link')
  expect(sheet.button('Done')).toBeDefined()
  sheet.click('Copy link')
  await vi.advanceTimersByTimeAsync(0)
  expect(sheet.draw()).toContain('The browser would not let the link be copied')
  const link = sheet.control('input', 'settings-link')
  expect(link.value).toBe(teamUrl)
  link.onFocus({ currentTarget: { select } })
  expect(select).toHaveBeenCalledOnce()

  sheet.click('Copy link')
  await vi.advanceTimersByTimeAsync(0)
  expect(sheet.draw()).toContain('The link is on the clipboard')
  expect(sheet.button('Copied')).toBeDefined()
  expect(writeText.mock.calls).toEqual([[teamUrl], [teamUrl]])
  await vi.advanceTimersByTimeAsync(2000)
  expect(sheet.draw()).not.toContain('The link is on the clipboard')
  expect(sheet.button('Copy link')).toBeDefined()
})

it.each([
  { name: 'current team link', mode: 'team', own: true, missing: 'Sign in to stop this team link' },
  { name: 'other team link', mode: 'team', own: false, missing: 'Sign in to stop this link' },
  { name: 'public link', mode: 'link', own: false, missing: 'Sign in to stop this link' },
] as const)('preserves the record through failures and removes it on retry for the $name', async ({ mode, own, missing }) => {
  const record = { id: row.id, key: 'k'.repeat(43), word: 'w'.repeat(43), expiresAt: row.expiresAt, of: 'snapshot' }
  const origin = { share: row.id, version: 3 }
  if (own) setOrigin(diagram, origin)
  else noteShare(diagram, record)
  const saved = () => own ? originOf(diagram) : shareOf(diagram)
  expect(saved()).toEqual(own ? origin : record)

  const request = stubService(async () => { throw new Error('offline') })
  const idToken = signIn(null)
  const sheet = settings({ ...row, mode }, mode === 'team' ? owner : null)
  const markup = sheet.draw()
  if (mode === 'link') {
    expect(markup).not.toContain('settings-link')
    expect(markup).not.toContain('Copy link')
  }
  expect(sheet.click('Stop sharing')).toContain(mode === 'team' ? 'Stop this team link?' : 'Stop this link?')

  expect(sheet.click('Stop the link')).toContain('Stopping…')
  expect(sheet.button('Stopping…').disabled).toBe(true)
  await vi.waitFor(() => expect(sheet.draw()).toContain(missing))
  expect(request).not.toHaveBeenCalled()

  await settle()
  request.mockClear()
  idToken.mockResolvedValue('test-token')
  expect(sheet.click('Stop the link')).toContain('Stopping…')
  await vi.waitFor(() => expect(sheet.draw()).toContain('The share service did not answer'))
  expect(sheet.button('Stop the link').disabled).toBe(false)
  expect(saved()).toEqual(own ? origin : record)
  expect(sheet.onClose).not.toHaveBeenCalled()

  request.mockResolvedValueOnce(json(null))
  sheet.click('Stop the link')
  await vi.waitFor(() => expect(sheet.onClose).toHaveBeenCalledOnce())
  expect(saved()).toBeNull()
  expect(request).toHaveBeenCalledTimes(2)
  expect(request).toHaveBeenLastCalledWith(service + path, expect.objectContaining({
    method: 'DELETE', headers: { Authorization: 'Bearer test-token' },
  }))
})

it('undoes Stopping… and says so when the check of the sign-in throws while stopping', async () => {
  const request = stubService(() => json(null))
  const idToken = signIn()
  const sheet = settings(row, owner)
  sheet.draw()
  // The first read of the token went to the load of the details; the stop’s own check is the one that rejects.
  idToken.mockRejectedValueOnce(new Error('offline'))
  expect(sheet.click('Stop sharing')).toContain('Stop this team link?')
  expect(sheet.click('Stop the link')).toContain('Stopping…')
  await vi.waitFor(() => expect(sheet.draw()).toContain('Your sign-in could not be checked, so this link was not stopped. Check the connection, then try again.'))
  expect(sheet.button('Stop the link').disabled).toBe(false)
  expect(request.mock.calls.filter(([, init]) => init?.method === 'DELETE')).toEqual([])
  expect(sheet.onClose).not.toHaveBeenCalled()
})

it('shows no stop error and sends no DELETE when the account switches while idToken is in flight', async () => {
  const request = stubService(() => json(null))
  let current: typeof who | null = who
  let rejectToken!: (error: Error) => void
  let resolveToken!: (token: string | null) => void
  const idToken = vi.fn<() => Promise<string | null>>().mockResolvedValue('ana-token')
  firebaseAuthIs({
    ...originalAuth,
    available: true,
    current: () => current,
    idToken,
    whenChanged: (listener) => { listener(current); return () => {} },
  })
  const sheet = settings(row, owner)
  sheet.draw()
  await settle()

  // Rejection path after account switch: no error shown to ben, and ana's button resets.
  sheet.click('Stop sharing')
  idToken.mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectToken = reject }))
  expect(sheet.click('Stop the link')).toContain('Stopping…')
  current = { uid: 'ben', email: 'ben@work.example', hd: 'work.example' }
  rejectToken(new Error('offline'))
  await settle()
  expect(sheet.draw()).not.toContain('Your sign-in could not be checked')
  current = who
  expect(sheet.draw()).not.toContain('Stopping…')
  expect(sheet.button('Stop the link').disabled).toBe(false)
  await settle()

  // Resolution path after account switch: DELETE is never sent with ben's token, and ana's button resets.
  idToken.mockImplementationOnce(() => new Promise((resolve) => { resolveToken = resolve }))
  expect(sheet.click('Stop the link')).toContain('Stopping…')
  current = { uid: 'ben', email: 'ben@work.example', hd: 'work.example' }
  resolveToken('ben-token')
  await settle()
  current = who
  expect(sheet.draw()).not.toContain('Stopping…')
  expect(sheet.button('Stop the link').disabled).toBe(false)
  expect(request.mock.calls.filter(([, init]) => init?.method === 'DELETE')).toEqual([])
  expect(sheet.onClose).not.toHaveBeenCalled()
  await settle()

  // Sign-out path while idToken is pending: reset Stopping… and ask to sign in instead of returning silently.
  idToken.mockImplementationOnce(() => new Promise((resolve) => { resolveToken = resolve }))
  expect(sheet.click('Stop the link')).toContain('Stopping…')
  current = null
  resolveToken(null)
  await settle()
  const afterSignOut = sheet.draw()
  expect(afterSignOut).toContain('Sign in to stop this link.')
  expect(afterSignOut).not.toContain('Stopping…')
  expect(request.mock.calls.filter(([, init]) => init?.method === 'DELETE')).toEqual([])
})

it('keeps the row expiry when the service refuses a request and shows the next link’s service expiry and version', async () => {
  const next = { ...row, id: 'bbcdefghijklmnop', title: 'Checkout' }
  const expiresAt = '2091-05-01T00:00:00.000Z'
  signIn()
  const request = stubService((_method, url) => url === path
    ? json({ error: 'team' }, 403)
    : json({ expiresAt, title: 'Published checkout', version: 7 }))
  const sheet = settings()
  expect(sheet.draw()).toContain(worksUntil(row.expiresAt))
  await vi.waitFor(() => expect(sheet.draw()).toContain('This team link is for one Workspace'))
  sheet.draw(next)
  await vi.waitFor(() => {
    const markup = sheet.draw(next)
    expect(markup).toContain(worksUntil(expiresAt))
    expect(markup).toContain('Version 7 is what your team opens.')
    expect(markup).not.toContain('settings-title')
  })
  expect(request).toHaveBeenCalledTimes(2)
})

it('ignores an older metadata response after the selected link changes', async () => {
  const next = { ...row, id: 'bbcdefghijklmnop' }
  const old = pendingResponse()
  signIn()
  const request = stubService((_method, url) => url === path
    ? old.promise
    : json({ expiresAt: next.expiresAt, version: 2 }))
  const sheet = settings()
  sheet.draw()
  await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1))
  sheet.draw(next)
  await vi.waitFor(() => expect(sheet.draw(next)).toContain('Version 2 is what your team opens.'))
  old.resolve(json({ expiresAt: row.expiresAt, version: 99 }))
  await settle()
  expect(sheet.draw(next)).toContain('Version 2 is what your team opens.')
})

it('shows owner controls after ownership is confirmed without a local record', async () => {
  signIn()
  stubService((_method, url) => url === path
    ? json({ expiresAt: row.expiresAt })
    : json({ hooks: [] }))
  const sheet = settings(row, owner)
  const html = sheet.draw()
  expect(html).toContain('settings-title')
  expect(html).toContain('Keep current lifetime')
  expect(html).toContain('Stop sharing')
  await vi.waitFor(() => expect(sheet.draw()).toContain('Tell a channel'))
})

it('hides owner controls from a publisher with a local record', () => {
  ownerRecord()
  signIn()
  const html = settings(row, { part: 'publisher' }).draw()
  expect(html).not.toContain('settings-title')
  expect(html).not.toContain('settings-days')
  expect(html).not.toContain('Tell a channel')
  expect(html).not.toContain('Stop sharing')
})

it('edits the owner’s defaults and recovers from channel add, test and removal failures', async () => {
  ownerRecord()
  signIn()
  const hook = { n: 2, host: 'hooks.slack.com', last4: 'wxyz', failures: 3, disabled: true }
  const hooks = path + '/hooks'
  const added = pendingResponse()
  let list = [hook]
  const request = stubService((method, url) => {
    if (method === 'GET' && url === path) return json({ expiresAt: row.expiresAt })
    if (method === 'GET' && url === hooks) return json({ hooks: list })
    throw new Error(`Unexpected request ${method} ${url}`)
  })
  const sheet = settings(row, owner)
  const field = (id: string) => sheet.control('input', 'settings-' + id)
  const typeUrl = (value: string) => field('hook-url').onChange({ target: { value } })
  sheet.draw()
  expect(field('title').value).toBe('Saved title')
  expect(sheet.control('select', 'settings-days').value).toBe('')
  field('title').onChange({ target: { value: 'New title' } })
  sheet.control('select', 'settings-days').onChange({ target: { value: '365' } })
  await vi.waitFor(() => expect(sheet.draw()).toContain('Turned off after three missed updates. Remove and add a working URL again to turn it back on.'))
  expect(field('title').value).toBe('New title')
  expect(sheet.control('select', 'settings-days').value).toBe(365)

  const url = 'https://hooks.slack.com/services/T0000/B0000/abcd'
  typeUrl(url)
  sheet.draw()
  request.mockResolvedValueOnce(json({ error: 'word' }, 400))
  sheet.click('Add')
  expect(sheet.button('Adding…').disabled).toBe(true)
  await vi.waitFor(() => expect(sheet.draw()).toContain('Use the channel'))
  expect(field('hook-url').value).toBe(url)
  expect(request).toHaveBeenLastCalledWith(service + hooks, expect.objectContaining({
    method: 'PUT', body: JSON.stringify({ url }),
  }))

  request.mockReturnValueOnce(added.promise)
  sheet.click('Add')
  typeUrl('a new draft')
  const newHook = { ...hook, n: 3, last4: 'abcd', failures: 0, disabled: false }
  list = [hook, newHook]
  added.resolve(json(newHook, 201))
  await vi.waitFor(() => expect(sheet.draw()).toContain('····abcd'))
  expect(field('hook-url').value).toBe('a new draft')

  const slowTest = pendingResponse()
  request.mockReturnValueOnce(slowTest.promise)
  sheet.click('Send a test')
  await vi.waitFor(() => expect(request).toHaveBeenLastCalledWith(service + hooks + '/2', expect.objectContaining({ method: 'POST' })))
  request.mockResolvedValueOnce(json({ error: 'hook' }, 502))
  sheet.click('Remove')
  await vi.waitFor(() => expect(sheet.draw()).toContain('The channel did not take the message'))
  expect(sheet.draw()).toContain('····wxyz')

  list = [newHook]
  request.mockResolvedValueOnce(json(null))
  sheet.click('Remove')
  await vi.waitFor(() => {
    const markup = sheet.draw()
    expect(markup).not.toContain('····wxyz')
    expect(markup).not.toContain('The channel did not take the message')
    expect(markup).toContain('····abcd')
  })
  expect(request.mock.calls.filter(([, init]) => init?.method === 'DELETE').map(([url]) => url))
    .toEqual([service + hooks + '/2', service + hooks + '/2'])
  slowTest.resolve(json({ error: 'hook' }, 502))
  await settle()
  expect(sheet.draw()).not.toContain('The channel did not take the message')
  expect(field('hook-url').value).toBe('a new draft')

  request.mockResolvedValueOnce(json({ error: 'hook' }, 502))
  sheet.click('Send a test')
  await vi.waitFor(() => expect(sheet.draw()).toContain('The channel did not take the message'))
  request.mockResolvedValueOnce(json({ sent: true }))
  sheet.click('Send a test')
  await vi.waitFor(() => expect(sheet.draw()).not.toContain('The channel did not take the message'))
  expect(request).toHaveBeenLastCalledWith(service + hooks + '/3', expect.objectContaining({ method: 'POST' }))
})
