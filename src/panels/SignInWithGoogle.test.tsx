import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { firebaseAuth, firebaseAuthIs, type SignedIn } from '../io/firebaseAuth.ts'
import { SignInError } from '../io/signInError.ts'
import { panelTest } from '../testing/panelTest.ts'
import { promiseGate } from '../testing/promiseGate.ts'
import { SignInWithGoogle } from './SignInWithGoogle.tsx'

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  ...(await import('../testing/panelTest.ts')).panelReactHooks(() => panel.slots()),
}))

const then = vi.fn()
const signIn = vi.fn<() => Promise<SignedIn | null>>()
const panel = panelTest(() => renderToStaticMarkup(<SignInWithGoogle then={then} />))
const { draw, click, button } = panel
const originalAuth = firebaseAuth()
const NAME = 'Sign in with Google'
const person: SignedIn = { uid: 'ana', email: null, hd: null }

beforeEach(() => {
  panel.reset()
  then.mockReset()
  signIn.mockReset()
  firebaseAuthIs({ ...originalAuth, available: true, signInWithGoogle: signIn })
})

afterEach(() => {
  panel.dispose()
  firebaseAuthIs(originalAuth)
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
  [new SignInError('popup-blocked'), 'allow pop-ups for this site'],
  [new SignInError('no-connection'), 'Check your connection'],
  [new SignInError('unknown'), 'Could not sign you in'],
  [new Error('unexpected'), 'Could not sign you in'],
])('explains %s beside the button until the next try', async (error, words) => {
  signIn.mockRejectedValueOnce(error).mockResolvedValueOnce(null)
  draw()
  click(NAME)
  await vi.waitFor(() => expect(draw()).toMatch(new RegExp(`role="alert"[^>]*>[^<]*${words}`)))
  expect(then).not.toHaveBeenCalled()
  expect(click(NAME)).not.toContain('role="alert"')
})
