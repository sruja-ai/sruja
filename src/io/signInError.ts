/** Why a Google sign-in did not finish. A window the person closed is not one of these: that sign-in returns null. */
export type SignInErrorReason = 'popup-blocked' | 'no-connection' | 'unknown'

/** Thrown by `signInWithGoogle` when the sign-in did not finish and the person did not close the window. */
export class SignInError extends Error {
  readonly reason: SignInErrorReason

  constructor(reason: SignInErrorReason) {
    super(reason)
    this.name = 'SignInError'
    this.reason = reason
  }
}

// `cancelled-popup-request` is an earlier window replaced by a newer one.
const CLOSED_CODES = ['auth/popup-closed-by-user', 'auth/cancelled-popup-request', 'auth/user-cancelled']

/** Reads an error thrown by Firebase's popup sign-in. Returns 'closed' when the person ended it. */
export function signInErrorReason(error: unknown): SignInErrorReason | 'closed' {
  const { code, customData } = (error ?? {}) as { code?: unknown; customData?: { type?: unknown } }
  if (typeof code !== 'string') return 'unknown'
  if (CLOSED_CODES.includes(code)) return 'closed'
  if (code === 'auth/popup-blocked') return 'popup-blocked'
  if (code.startsWith('auth/network-request')) return 'no-connection'
  // Firebase reports a Google script that did not load as an internal error that carries the script's error event.
  if (code === 'auth/internal-error' && customData?.type === 'error') return 'no-connection'
  return 'unknown'
}

const SIGN_IN_ERROR_MSG: Record<SignInErrorReason, string> = {
  // The first press can be blocked only because Firebase was still loading, so pressing again comes first.
  'popup-blocked': 'Your browser blocked the Google sign-in window. Try again. If it is still blocked, allow pop-ups for this site.',
  'no-connection': 'Could not reach Google sign-in. Check your connection and try again. If that does not help, reload the page.',
  unknown: 'Could not sign you in. Try again. If it keeps happening, reload the page.',
}

/** The message for an error thrown by `signInWithGoogle`, with what to do next. */
export function signInErrorMessage(error: unknown): string {
  return SIGN_IN_ERROR_MSG[error instanceof SignInError ? error.reason : 'unknown']
}
