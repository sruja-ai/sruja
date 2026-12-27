import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { firebaseAuth, firebaseAuthIs, type SignedIn } from '../io/firebaseAuth.ts'
import { githubSignInIs } from '../io/githubSignIn.ts'
import { signInErrorFor } from '../io/signInErrorFor.ts'
import { panelTest } from '../testing/panelTest.ts'
import { promiseGate } from '../testing/promiseGate.ts'
import { SignInButtons } from './SignInButtons.tsx'
import { clearSignInRefusal } from './signInRefusal.ts'

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  ...(await import('../testing/panelTest.ts')).panelReactHooks(() => panel.slots()),
}))

const then = vi.fn()
const signIn = vi.fn<() => Promise<SignedIn | null>>()
const signInGithub = vi.fn<() => Promise<SignedIn | null>>()
const panel = panelTest(() => renderToStaticMarkup(<SignInButtons then={then} />))
const { draw, click, button } = panel
const originalAuth = firebaseAuth()
const NAME = 'Sign in with Google'
const person: SignedIn = { uid: 'ana', email: null, hd: null }

beforeEach(() => {
  panel.reset()
  then.mockReset()
  signIn.mockReset()
  githubSignInIs(false)
  signInGithub.mockReset()
  firebaseAuthIs({ ...originalAuth, available: true, signInWithGoogle: signIn, signInWithGithub: signInGithub })
})

afterEach(() => {
  panel.dispose()
  firebaseAuthIs(originalAuth)
  githubSignInIs(null)
  clearSignInRefusal()
})

it('says it is signing in, ignores a second press, and continues once signed in', async () => {
  const window = promiseGate()
  signIn.mockImplementation(() => window.promise.then(() => person))
  expect(draw()).toContain('aria-disabled="false"')
  const html = click(NAME)
  expect(html).toContain('Signing in…')
  expect(html).toContain('aria-disabled="true"')
  button('Signing in…').onClick()
  expect(signIn).toHaveBeenCalledOnce()
  expect(then).not.toHaveBeenCalled()
  window.resolve()
  await vi.waitFor(() => expect(draw()).toContain(NAME))
  expect(then).toHaveBeenCalledOnce()
  expect(draw()).not.toContain('role="alert"')
})

it('says nothing when the person closes the window', async () => {
  signIn.mockResolvedValue(null)
  draw()
  click(NAME)
  await vi.waitFor(() => expect(draw()).toContain(NAME))
  expect(draw()).not.toContain('role="alert"')
  expect(then).not.toHaveBeenCalled()
})

it.each([
  [signInErrorFor('popup-blocked', 'google'), 'allow pop-ups for this site'],
  [signInErrorFor('no-connection', 'google'), 'Check your connection'],
  [signInErrorFor('unknown', 'google'), 'Could not sign you in'],
  [new Error('unexpected'), 'Could not sign you in'],
])('explains %s beside the button until the next try', async (error, words) => {
  signIn.mockRejectedValueOnce(error).mockResolvedValueOnce(null)
  draw()
  click(NAME)
  await vi.waitFor(() => expect(draw()).toMatch(new RegExp(`role="alert"[^>]*>[^<]*${words}`)))
  expect(then).not.toHaveBeenCalled()
  expect(click(NAME)).not.toContain('role="alert"')
})

const GITHUB_NAME = 'Sign in with GitHub'

it('shows only Google where GitHub is off, or cannot be used', () => {
  expect(draw()).not.toContain('GitHub')
  githubSignInIs(true)
  expect(renderToStaticMarkup(<SignInButtons googleOnly />)).not.toContain('GitHub')
})

it('offers Google first, then GitHub with what is read from it', () => {
  githubSignInIs(true)
  const html = draw()
  expect(html.indexOf(NAME)).toBeLessThan(html.indexOf(GITHUB_NAME))
  expect(html).toContain('Sruja reads your GitHub email address, even if it is private.')
})

it.each([
  [NAME, GITHUB_NAME, signIn, signInGithub],
  [GITHUB_NAME, NAME, signInGithub, signIn],
])('does not start another sign-in while %s is pending', async (pressed, other, started, waiting) => {
  githubSignInIs(true)
  const window = promiseGate()
  started.mockImplementation(() => window.promise.then(() => person))
  draw()
  const html = click(pressed)
  expect(html).toContain('Signing in…')
  expect(html).toContain(other)
  expect(html).not.toContain('aria-disabled="false"')
  button(other).onClick()
  expect(waiting).not.toHaveBeenCalled()
  window.resolve()
  await vi.waitFor(() => expect(then).toHaveBeenCalledOnce())
})

it.each([
  ['use-google', 'Sign in with Google once to connect GitHub'],
  ['unverified-email', 'Verify it in your GitHub email settings'],
  ['popup-blocked', 'blocked the GitHub sign-in window'],
] as const)('explains the GitHub error %s', async (reason, words) => {
  githubSignInIs(true)
  signInGithub.mockRejectedValueOnce(signInErrorFor(reason, 'github'))
  draw()
  click(GITHUB_NAME)
  await vi.waitFor(() => expect(draw()).toMatch(new RegExp(`role="alert"[^>]*>[^<]*${words}`)))
})

it('still says why a refused GitHub account was signed out when another sheet has replaced the buttons', async () => {
  githubSignInIs(true)
  let tell: (who: SignedIn | null) => void = () => {}
  firebaseAuthIs({ ...firebaseAuth(), whenChanged: (heard) => { tell = heard; heard(null); return () => {} } })
  const refused = promiseGate()
  signInGithub.mockImplementation(() => refused.promise.then(() => { throw signInErrorFor('unverified-email', 'github') }))
  draw()
  click(GITHUB_NAME)
  // The sign-out takes these buttons away before the reason is known.
  panel.dispose()
  panel.reset()
  expect(draw()).not.toContain('role="alert"')
  refused.resolve()
  await vi.waitFor(() => expect(draw()).toMatch(/role="alert"[^>]*>GitHub has not verified your primary email address/))
  expect(renderToStaticMarkup(<SignInButtons googleOnly />)).not.toContain('role="alert"')
  tell(person)
  expect(draw()).not.toContain('role="alert"')
})
