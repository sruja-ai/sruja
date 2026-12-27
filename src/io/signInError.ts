export type SignInProvider = 'google' | 'github'

/** Why a sign-in did not finish. A window the person closed is not one of these: that sign-in returns null. */
export type SignInErrorReason = 'popup-blocked' | 'no-connection' | 'use-google' | 'unverified-email' | 'unknown'

/** Thrown by `signInWithGoogle` and `signInWithGithub` when the sign-in did not finish and the person did not close the window. */
export class SignInError extends Error {
  readonly reason: SignInErrorReason
  readonly provider: SignInProvider

  constructor(reason: SignInErrorReason, provider: SignInProvider) {
    super(reason)
    this.name = 'SignInError'
    this.reason = reason
    this.provider = provider
  }
}

// `cancelled-popup-request` is an earlier window replaced by a newer one.
const CLOSED_CODES = ['auth/popup-closed-by-user', 'auth/cancelled-popup-request', 'auth/user-cancelled']

/** Reads an error thrown by Firebase's popup sign-in. Returns 'closed' when the person ended it. */
export function signInErrorReason(error: unknown): SignInErrorReason | 'closed' {
  const { code, customData } = (error ?? {}) as { code?: unknown; customData?: { type?: unknown } }
  if (typeof code !== 'string') return 'unknown'
  if (CLOSED_CODES.includes(code)) return 'closed'
  // Firebase keeps one account per address and has not linked the two. Sruja never links them by itself.
  if (code === 'auth/account-exists-with-different-credential') return 'use-google'
  if (code === 'auth/popup-blocked') return 'popup-blocked'
  if (code.startsWith('auth/network-request')) return 'no-connection'
  // Firebase reports a Google script that did not load as an internal error that carries the script's error event.
  if (code === 'auth/internal-error' && customData?.type === 'error') return 'no-connection'
  return 'unknown'
}

/** The message for an error thrown by a sign-in, with what to do next. */
export function signInErrorMessage(error: unknown): string {
  const { reason, provider } = error instanceof SignInError ? error : { reason: 'unknown', provider: 'google' }
  const name = provider === 'github' ? 'GitHub' : 'Google'
  switch (reason) {
    case 'popup-blocked':
      // The first press can be blocked only because Firebase was still loading, so pressing again comes first.
      return `Your browser blocked the ${name} sign-in window. Try again. If it is still blocked, allow pop-ups for this site.`
    case 'no-connection':
      return `Could not reach ${name} sign-in. Check your connection and try again. If that does not help, reload the page.`
    case 'use-google':
      return 'This email address already signs in with Google here. Use Sign in with Google instead.'
    case 'unverified-email':
      return 'GitHub has not verified your primary email address. Verify it in your GitHub email settings, then try again.'
    default:
      return 'Could not sign you in. Try again. If it keeps happening, reload the page.'
  }
}
