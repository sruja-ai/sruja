/*
 * Firebase Auth (Google provider) for sharing: who owns a link and which Workspace they belong to. This is not the
 * Google Drive sign-in (`files/googleAuth.ts`): that one holds a Drive access token in memory and is not stored. Here
 * the Firebase SDK keeps its own session; no Google API token is stored by this app.
 *
 * Sign-in order matters: the popup, then Google's ID token from `credentialFromResult`, then `POST /me/session`, then
 * `getIdToken(true)` so the new `hd` claim is in the token this app sends.
 */

import { getApp, getApps, initializeApp } from 'firebase/app'
import { GoogleAuthProvider, getAuth, signInWithPopup, signOut as firebaseSignOut } from 'firebase/auth'
import type { User } from 'firebase/auth'
import { startShareSession } from './share.ts'

export type SignedIn = {
  uid: string
  email: string | null
  /** Google's hosted domain, when the account is a Workspace one. Copied onto the Firebase user by POST /me/session. */
  hd: string | null
}

export type AuthApi = {
  /** False where the Firebase web config is not in this build: no sign-in, no team mode. */
  available: boolean
  signInWithGoogle(): Promise<SignedIn | null>
  signOut(): Promise<void>
  current(): SignedIn | null
  /** A Firebase ID token to send as `Authorization: Bearer …`. `true` refreshes after /me/session. */
  idToken(force?: boolean): Promise<string | null>
  whenChanged(heard: (who: SignedIn | null) => void): () => void
}

function settings(): { apiKey: string; authDomain: string; projectId: string } | null {
  const apiKey = (import.meta.env.VITE_FIREBASE_API_KEY as string | undefined) ?? ''
  const authDomain = (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined) ?? ''
  const projectId = (import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined) ?? ''
  return apiKey && authDomain && projectId ? { apiKey, authDomain, projectId } : null
}

let api: AuthApi | null = null
const heard = new Set<(who: SignedIn | null) => void>()
let who: SignedIn | null = null

export function firebaseAuth(): AuthApi {
  return api ?? wire()
}

function tell(next: SignedIn | null): void {
  who = next
  for (const listen of heard) listen(next)
}

function of(user: User | null, hdFromClaim?: string | null): SignedIn | null {
  if (!user) return null
  return { uid: user.uid, email: user.email, hd: hdFromClaim ?? null }
}

function wire(): AuthApi {
  const config = settings()
  if (!config) {
    api = {
      available: false,
      async signInWithGoogle() {
        return null
      },
      async signOut() {},
      current: () => null,
      async idToken() {
        return null
      },
      whenChanged: () => () => {},
    }
    return api
  }

  const app = getApps().length ? getApp() : initializeApp(config)
  const auth = getAuth(app)
  auth.onAuthStateChanged((user) => tell(of(user)))

  api = {
    available: true,
    async signInWithGoogle() {
      const provider = new GoogleAuthProvider()
      let googleIdToken: string | null = null
      let firebaseUser: User | null = null
      try {
        const result = await signInWithPopup(auth, provider)
        firebaseUser = result.user
        googleIdToken = GoogleAuthProvider.credentialFromResult(result)?.idToken ?? null
      } catch {
        return null
      }
      let hd: string | null = null
      if (googleIdToken && firebaseUser) {
        const token = await firebaseUser.getIdToken()
        const session = await startShareSession(token, googleIdToken)
        if (session.ok) {
          hd = session.value.hd
          // The hd claim only shows up in the next Firebase ID token.
          await firebaseUser.getIdToken(true)
        }
      }
      const fresh = of(auth.currentUser, hd)
      tell(fresh)
      return fresh
    },
    async signOut() {
      await firebaseSignOut(auth)
      tell(null)
    },
    current: () => who,
    async idToken(force = false) {
      return auth.currentUser ? auth.currentUser.getIdToken(force) : null
    },
    whenChanged(listen) {
      heard.add(listen)
      listen(who)
      return () => heard.delete(listen)
    },
  }
  return api
}
