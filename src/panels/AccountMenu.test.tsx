import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { firebaseAuth, firebaseAuthIs, type SignedIn } from '../io/firebaseAuth.ts'
import { shareServiceIs } from '../io/share.ts'
import { noteSignIn } from '../io/signInNote.ts'
import type { Account } from '../state/account.ts'
import { useUi } from '../state/ui.ts'
import { panelTest } from '../testing/panelTest.ts'
import { promiseGate } from '../testing/promiseGate.ts'
import { AccountMenu } from './AccountMenu.tsx'
import { AccountPanel } from './AccountPanel.tsx'

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  ...(await import('../testing/panelTest.ts')).panelReactHooks(() => panel.slots()),
}))

const BACKUP = 'Signing in does not back up your diagrams. They stay in this browser unless you save them to a file or share them.'
const ana: SignedIn = { uid: 'ana', email: 'ana@example.org', hd: 'example.org' }
const originalAuth = firebaseAuth()
const signOut = vi.fn<() => Promise<void>>()
const checkAgain = vi.fn()
const onDone = vi.fn()
let account: Account
let isPanel: boolean
const panel = panelTest(
  () => renderToStaticMarkup(isPanel ? <AccountPanel account={account} checkAgain={checkAgain} onDone={onDone} /> : <AccountMenu />),
  // The effects need a page. The browser walk checks the focus.
  { beforeEffects: () => void vi.stubGlobal('document', { activeElement: null }) },
)
const { draw, click, button } = panel

function authIs(who: SignedIn | null, available = true) {
  firebaseAuthIs({ ...originalAuth, available, current: () => who, idToken: async () => null, signOut, whenChanged: () => () => {} })
}

beforeEach(() => {
  const entries = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value),
    removeItem: (key: string) => entries.delete(key),
  })
  panel.reset()
  signOut.mockReset()
  checkAgain.mockReset()
  onDone.mockReset()
  isPanel = true
  shareServiceIs('https://share.example')
  authIs(null)
  useUi.setState({ library: false, libraryAt: null, unseenWatched: 0 })
})

afterEach(() => {
  panel.dispose()
  firebaseAuthIs(originalAuth)
  shareServiceIs(null)
  vi.unstubAllGlobals()
})

it('shows no button in a build without sign-in or without team links', () => {
  isPanel = false
  authIs(null, false)
  expect(renderToStaticMarkup(<AccountMenu />)).toBe('')
  authIs(null)
  shareServiceIs('')
  expect(renderToStaticMarkup(<AccountMenu />)).toBe('')
})

it('names the button by who is signed in, and says neither while that is being checked', () => {
  isPanel = false
  expect(draw()).toContain('aria-label="Sign in"')

  panel.reset()
  noteSignIn(true)
  const checking = draw()
  expect(checking).toContain('aria-label="Account"')
  expect(checking).not.toContain('Sign in')

  panel.reset()
  authIs(ana)
  const signedIn = draw()
  expect(signedIn).toContain('aria-label="Account: ana@example.org"')
  expect(signedIn).toContain('>A</span>')
  expect(signedIn).not.toContain('<img')
})

it('says what signing in is for and that it is no back-up', () => {
  account = { state: 'signed-out' }
  const html = draw()
  expect(html).toContain('Sign in to make and open team links, and to see your links on any device.')
  expect(html).toContain('Sign in with Google')
  expect(html).toContain(BACKUP)
})

it('shows the address and the Workspace, and opens the Library at My links and at Watching', () => {
  account = { state: 'signed-in', who: ana }
  useUi.setState({ unseenWatched: 2 })
  const html = draw()
  expect(html).toContain('Signed in as ana@example.org')
  expect(html).toContain('Workspace example.org')
  expect(html).toContain('2 with a version you have not seen')
  expect(html).toContain(BACKUP)
  expect(html).not.toContain('could not confirm')

  const press = (name: string | RegExp) => (button(name).onClick as unknown as (event: object) => void)({ currentTarget: { closest: () => null } })
  press('My links')
  expect(useUi.getState()).toMatchObject({ library: true, libraryAt: 'my-links' })
  press(/^Watched links/)
  expect(useUi.getState()).toMatchObject({ library: true, libraryAt: 'watching' })
  expect(onDone).toHaveBeenCalledTimes(2)
  useUi.getState().setLibrary(false)
  expect(useUi.getState().libraryAt).toBeNull()
})

it('shows no Workspace for a personal account, and says when the check of it did not finish', () => {
  account = { state: 'signed-in', who: { ...ana, hd: null } }
  expect(draw()).not.toContain('Workspace')
  account = { state: 'signed-in', who: { ...ana, hd: null, sessionFailed: true } }
  expect(draw()).toContain('We could not confirm your account, so team links stay off. Open My links to try again.')
})

it.each<[string, Partial<SignedIn>, string | null]>([
  ['Google', {}, 'Signs in with Google<'],
  ['GitHub', { hd: null, provider: 'github', personalGithub: true }, 'Signs in with GitHub<'],
  ['both', { hasBothProviders: true }, 'Signs in with Google and GitHub<'],
  ['a provider that cannot be read', { hd: null, provider: 'unknown', sessionFailed: true }, null],
])('names how the account signs in: %s', (_label, change, line) => {
  account = { state: 'signed-in', who: { ...ana, ...change } }
  if (line) expect(draw()).toContain(line)
  else expect(draw()).not.toContain('Signs in with')
})

it('says to reload the page when the provider could not be read at all, since My links has no try again for it', () => {
  account = { state: 'signed-in', who: { ...ana, hd: null, sessionFailed: true, provider: 'unknown' } }
  const html = draw()
  expect(html).toContain('We could not finish checking your account, so team links stay off. Check your connection, then reload the page.')
  expect(html).not.toContain('Open My links to try again.')
})

it('says it is signing out, ignores a second press, and says when it did not go through', async () => {
  account = { state: 'signed-in', who: ana }
  const gate = promiseGate()
  signOut.mockImplementationOnce(() => gate.promise.then(() => { throw new Error('offline') })).mockResolvedValue()
  draw()
  expect(click('Sign out')).toContain('Signing out…')
  button('Signing out…').onClick()
  expect(signOut).toHaveBeenCalledOnce()
  gate.resolve()
  await vi.waitFor(() => expect(draw()).toContain('Could not sign you out. You are still signed in on this browser. Try again.'))

  click('Sign out')
  await vi.waitFor(() => expect(draw()).not.toContain('Signing out…'))
  expect(signOut).toHaveBeenCalledTimes(2)
  expect(draw()).not.toContain('Could not sign you out')
})

it('offers another try when the sign-in could not be checked', () => {
  account = { state: 'checking' }
  expect(draw()).toContain('Checking your sign-in…')
  account = { state: 'unreachable' }
  const html = draw()
  expect(html).toContain('We could not check whether you are signed in.')
  expect(html).not.toContain('Sign in with Google')
  click('Try again')
  expect(checkAgain).toHaveBeenCalledOnce()
})
