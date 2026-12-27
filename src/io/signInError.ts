export type SignInProvider = 'google' | 'github'

/** Why a sign-in did not finish. A window the person closed is not one of these: that sign-in returns null. */
export type SignInErrorReason = 'popup-blocked' | 'no-connection' | 'use-google' | 'unverified-email' | 'unknown'

/**
 * Thrown by `signInWithGoogle` and `signInWithGithub` when the sign-in did not finish and the person did not close the
 * window. Its message is the one to show, with what to do next. `signInErrorFor` makes one from a reason.
 */
export class SignInError extends Error {
  readonly reason: SignInErrorReason
  readonly provider: SignInProvider

  constructor(reason: SignInErrorReason, provider: SignInProvider, message: string) {
    super(message)
    this.name = 'SignInError'
    this.reason = reason
    this.provider = provider
  }
}

export const nameOfProvider = (provider: SignInProvider): string => (provider === 'github' ? 'GitHub' : 'Google')

/** The error for a sign-in that could not reach the provider. It is here because the other messages load with Firebase, which itself can be out of reach. */
export const noConnectionError = (provider: SignInProvider): SignInError =>
  new SignInError('no-connection', provider, `Could not reach ${nameOfProvider(provider)} sign-in. Check your connection and try again. If that does not help, reload the page.`)

export const SIGN_IN_FAILED_MSG = 'Could not sign you in. Try again. If it keeps happening, reload the page.'

/** The message for an error thrown by a sign-in, with what to do next. */
export const signInErrorMessage = (error: unknown): string => (error instanceof SignInError ? error.message : SIGN_IN_FAILED_MSG)
