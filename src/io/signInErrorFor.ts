import { SIGN_IN_FAILED_MSG, SignInError, nameOfProvider, noConnectionError } from './signInError.ts'
import type { SignInErrorReason, SignInProvider } from './signInError.ts'

/** Makes the error for a reason, with its message. Loaded with Firebase, so the first page load does not carry the messages. */
export function signInErrorFor(reason: SignInErrorReason, provider: SignInProvider): SignInError {
  if (reason === 'no-connection') return noConnectionError(provider)
  const messages = {
    // The first press can be blocked only because Firebase was still loading, so pressing again comes first.
    'popup-blocked': `Your browser blocked the ${nameOfProvider(provider)} sign-in window. Try again. If it is still blocked, allow pop-ups for this site.`,
    'use-google': 'You already use Google with this email address, and GitHub could not be added to that account. Sign in with Google instead.',
    'unverified-email': 'GitHub has not verified your primary email address. Verify it in your GitHub email settings, then try again.',
    unknown: SIGN_IN_FAILED_MSG,
  }
  return new SignInError(reason, provider, messages[reason])
}
