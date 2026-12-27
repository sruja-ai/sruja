/*
 * The steps of a sign-in, from the provider's window to the answer of the share service. Loaded with Firebase, so the
 * first page load does not carry them. `firebaseAuth.ts` says who is signed in and tells the listeners.
 */

import type { Auth, AuthError, AuthProvider, OAuthCredential, UserCredential } from 'firebase/auth'
import { noteUnsure } from './accountClaims.ts'
import type { UserLite } from './accountClaims.ts'
import type { SignedIn } from './firebaseAuth.ts'
import { WAIT_ASK, askShareServiceFor } from './shareRequest.ts'
import type { Refusal } from './shareRequest.ts'
import { SignInError } from './signInError.ts'
import type { SignInErrorReason, SignInProvider } from './signInError.ts'
import { pageStorage } from './storage.ts'

export { noteUnsure, ofUser } from './accountClaims.ts'

export type AuthModule = typeof import('firebase/auth')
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

/** What the sign-in window returned, which the service checks once with Google or GitHub. */
type SignInProof = { googleIdToken: string } | { githubAccessToken: string }

/**
 * Has the service confirm the account behind a sign-in and write its claims. The app must refresh its ID token after
 * this. Refused with `email` when a GitHub account has no verified primary address.
 */
async function startShareSession(idToken: string, proof: SignInProof): Promise<{ ok: true; value: { uid: string; hd: string | null } } | { ok: false; reason: Refusal | 'email' }> {
  const response = await askShareServiceFor('/me/session', {
    method: 'POST',
    headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(proof),
  }, WAIT_ASK)
  if (typeof response === 'string') return { ok: false, reason: response }
  // The request's own limit ends with the headers. A body that never arrives must not hold the sign-in open.
  const bodyTimeout = new Promise<null>((resolve) => setTimeout(resolve, WAIT_ASK, null))
  const body = (await Promise.race([response.json().catch(() => null), bodyTimeout])) as { uid?: string; hd?: string | null; error?: Refusal | 'email' } | null
  if (!response.ok || !body?.uid) return { ok: false, reason: body?.error ?? 'bad-answer' }
  return { ok: true, value: { uid: body.uid, hd: body.hd ?? null } }
}

// `cancelled-popup-request` is an earlier window replaced by a newer one.
const CLOSED_CODES = ['auth/popup-closed-by-user', 'auth/cancelled-popup-request', 'auth/user-cancelled']

/** Reads an error thrown by Firebase's popup sign-in. Returns 'closed' when the person ended it. */
function signInErrorReason(error: unknown): SignInErrorReason | 'closed' {
  const { code, customData } = (error ?? {}) as { code?: unknown; customData?: { type?: unknown } }
  if (typeof code !== 'string') return 'unknown'
  if (CLOSED_CODES.includes(code)) return 'closed'
  // Firebase keeps one account per address. The two are connected once the person has signed in with Google as well.
  if (code === 'auth/account-exists-with-different-credential') return 'use-google'
  if (code === 'auth/popup-blocked') return 'popup-blocked'
  if (code.startsWith('auth/network-request')) return 'no-connection'
  // Firebase reports a Google script that did not load as an internal error that carries the script's error event.
  if (code === 'auth/internal-error' && customData?.type === 'error') return 'no-connection'
  return 'unknown'
}

/**
 * A GitHub sign-in refused because its address already belongs to a Google sign-in. It waits here, on this page only,
 * for the person to sign in with Google too, which proves that both accounts are theirs.
 */
let githubToConnect: { email: string; credential: OAuthCredential } | null = null

function keepGithubToConnect(error: unknown, { GithubAuthProvider }: AuthModule): void {
  const credential = GithubAuthProvider.credentialFromError(error as AuthError)
  const email = (error as AuthError).customData?.email
  githubToConnect = credential && email ? { email: email.toLowerCase(), credential } : null
}

/**
 * Connects the waiting GitHub sign-in to the Google account with the same address, so either button works from then on.
 * Returns the Google sign-in to go on with, which is `result` when nothing was connected.
 */
async function connectGithub(result: UserCredential, auth: Auth, authMod: AuthModule): Promise<UserCredential> {
  const waiting = githubToConnect
  githubToConnect = null
  if (!waiting || result.user.email?.toLowerCase() !== waiting.email) return result
  const google = authMod.GoogleAuthProvider.credentialFromResult(result)
  if (!google) return result
  try {
    await authMod.linkWithCredential(result.user, waiting.credential)
  } catch {
    // The Google sign-in is good without it, and pressing the GitHub button again starts over.
    return result
  }
  // Another tab can have changed the account meanwhile, and that one stays.
  if (auth.currentUser?.uid !== result.user.uid) return result
  // Connecting makes this a GitHub session. The person chose Google, which can open Workspace links.
  return authMod.signInWithCredential(auth, google)
}

/** What a sign-in needs of `firebaseAuth.ts`. */
type SignInSteps = {
  auth: Auth
  authMod: AuthModule
  /** Makes everyone who asks for a token wait until this sign-in has ended. */
  holdChanges(): void
  /** Reads who Firebase has signed in now, without telling the listeners. */
  readCurrentUser(): Promise<SignedIn | null>
  tellCurrentUser(hdHint?: string | null, isNewSignIn?: boolean): Promise<SignedIn | null>
}

/** Opens the provider's window and has the service confirm the account. The rules for the result are the same for both providers. */
export async function confirmSignIn(provider: SignInProvider, { auth, authMod, holdChanges, readCurrentUser, tellCurrentUser }: SignInSteps): Promise<SignedIn | null> {
  const isGithub = provider === 'github'
  const { authProvider, proofOf } = isGithub ? githubSetup(authMod) : googleSetup(authMod)
  let user: UserLite | null = null
  /** False once a sign-out or another sign-in, here or in another tab, has replaced this one. */
  const isThisSignIn = (now: SignedIn | null): boolean => now?.uid === user?.uid && (now?.provider === 'unknown' || (now?.provider === 'github') === isGithub)
  try {
    const signedIn = await authMod.signInWithPopup(auth, authProvider)
    holdChanges()
    const result = isGithub ? signedIn : await connectGithub(signedIn, auth, authMod)
    user = result.user
    const proof = proofOf(signedIn)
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
    if (reason === 'use-google' && isGithub) keepGithubToConnect(error, authMod)
    if (reason === 'closed' || (user && !isThisSignIn(now))) return null
    throw new SignInError(reason === 'use-google' && !isGithub ? 'unknown' : reason, provider)
  }
}
