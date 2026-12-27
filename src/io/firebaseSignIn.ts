/*
 * The popup sign-in with Google or GitHub. `firebaseAuth.ts` loads this together with Firebase, so it is not in the
 * startup files.
 */

import type { AuthProvider, UserCredential } from 'firebase/auth'
import { noteUnsure } from './firebaseAuth.ts'
import type { AuthModule, SignInConnection, SignedIn, UserLite } from './firebaseAuth.ts'
import { startShareSession } from './share.ts'
import type { SignInProof } from './share.ts'
import { SignInError } from './signInError.ts'
import type { SignInErrorReason, SignInProvider } from './signInError.ts'
import { pageStorage } from './storage.ts'

// `cancelled-popup-request` is an earlier window replaced by a newer one.
const CLOSED_CODES = ['auth/popup-closed-by-user', 'auth/cancelled-popup-request', 'auth/user-cancelled']

/** Reads an error thrown by Firebase's popup sign-in. Returns 'closed' when the person ended it. */
function signInErrorReason(error: unknown): SignInErrorReason | 'closed' {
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

type ProviderSetup = { authProvider: AuthProvider; proofOf: (result: UserCredential) => SignInProof | null }

function googleSetup({ GoogleAuthProvider }: AuthModule): ProviderSetup {
  return {
    authProvider: new GoogleAuthProvider(),
    proofOf: (result) => {
      const googleIdToken = GoogleAuthProvider.credentialFromResult(result)?.idToken
      return googleIdToken ? { googleIdToken } : null
    },
  }
}

/** The access token goes to the share service once and is never stored. */
function githubSetup({ GithubAuthProvider }: AuthModule): ProviderSetup {
  const authProvider = new GithubAuthProvider()
  authProvider.addScope('user:email')
  return {
    authProvider,
    proofOf: (result) => {
      const githubAccessToken = GithubAuthProvider.credentialFromResult(result)?.accessToken
      return githubAccessToken ? { githubAccessToken } : null
    },
  }
}

/** Opens the provider's window and has the service confirm the account. The rules for the result are the same for both providers. */
export async function confirmSignIn(provider: SignInProvider, { auth, authMod, readCurrentUser, tellCurrentUser, holdChange }: SignInConnection): Promise<SignedIn | null> {
  const isGithub = provider === 'github'
  const { authProvider, proofOf } = isGithub ? githubSetup(authMod) : googleSetup(authMod)
  let user: UserLite | null = null
  /** False once a sign-out or another sign-in, here or in another tab, has replaced this one. */
  const isThisSignIn = (now: SignedIn | null): boolean => now?.uid === user?.uid && (now?.provider === 'unknown' || (now?.provider === 'github') === isGithub)
  try {
    const result = await authMod.signInWithPopup(auth, authProvider)
    holdChange()
    user = result.user
    const proof = proofOf(result)
    let hd: string | null = null
    if (proof) {
      const session = await startShareSession(await user.getIdToken(), proof)
      // The answer is about this sign-in only. It must not sign out, or leave a note on, the one that replaced it.
      if (isThisSignIn(await readCurrentUser())) {
        const isRefused = !session.ok && isGithub && session.reason === 'email'
        // Without a session the account is not confirmed. The note says so after a reload too, rather than show it as personal.
        noteUnsure(pageStorage(), user.uid, !session.ok && !isRefused)
        if (isRefused) {
          // The service gives this account no access, so it must not look signed in.
          await authMod.signOut(auth)
          await tellCurrentUser()
          throw new SignInError('unverified-email', provider)
        }
        if (session.ok) {
          hd = session.value.hd
          await user.getIdToken(true)
        }
      }
    }
    const now = await tellCurrentUser(auth.currentUser?.uid === user.uid ? hd : null, true)
    return isThisSignIn(now) ? now : null
  } catch (error) {
    if (error instanceof SignInError) throw error
    // The listener was held back, so tell who is signed in now.
    const now = await tellCurrentUser()
    const reason = signInErrorReason(error)
    if (reason === 'closed' || (user && !isThisSignIn(now))) return null
    throw new SignInError(reason === 'use-google' && !isGithub ? 'unknown' : reason, provider)
  }
}
