/*
 * Firebase Auth (Google provider) for sharing. Loaded the first time someone signs in or opens a team link, so every
 * visitor does not download Firebase. This is not the Google Drive sign-in (`files/googleAuth.ts`).
 *
 * Sign-in order: the popup, Google's ID token from `credentialFromResult`, `POST /me/session`, then `getIdToken(true)`
 * so the new `hd` claim is in the token this app sends. `hd` is read back from the ID token on every load, so a reload
 * does not look like a personal account.
 */

import { startShareSession } from './share.ts'

export type SignedIn = {
  uid: string
  email: string | null
  /** Google's hosted domain, when the account is a Workspace one. */
  hd: string | null
  /** Set when the confirm of the Workspace (`POST /me/session`) did not go through at sign-in: the account may still be a Workspace one, and the sheets say so rather than treat it as personal. */
  sessionFailed?: true
}

export type AuthApi = {
  available: boolean
  signInWithGoogle(): Promise<SignedIn | null>
  signOut(): Promise<void>
  current(): SignedIn | null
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

/** Replaces the implementation (tests). */
export function firebaseAuthIs(replacement: AuthApi): void {
  api = replacement
  tell(replacement.current())
}

type UserLite = {
  uid: string
  email: string | null
  getIdToken(force?: boolean): Promise<string>
  getIdTokenResult(): Promise<{ claims: Record<string, unknown> }>
}

function hdOf(claims: Record<string, unknown>): string | null {
  const hd = claims.hd
  return typeof hd === 'string' && hd !== '' ? hd : null
}

async function ofUser(user: UserLite | null, hdHint?: string | null): Promise<SignedIn | null> {
  if (!user) return null
  const fromToken = await user
    .getIdTokenResult()
    .then((result) => hdOf(result.claims))
    .catch(() => null)
  return { uid: user.uid, email: user.email, hd: fromToken ?? hdHint ?? null }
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

  const load = async () => {
    const [{ initializeApp, getApps, getApp }, authMod] = await Promise.all([import('firebase/app'), import('firebase/auth')])
    const app = getApps().length ? getApp() : initializeApp(config)
    const auth = authMod.getAuth(app)
    auth.onAuthStateChanged((user) => {
      void ofUser(user as unknown as UserLite | null).then(tell)
    })
    // A saved session comes back on its own in the background. Wait for it, or a reload looks signed out.
    await (auth.authStateReady as (() => Promise<void>) | undefined)?.()
    const restored = await ofUser((auth.currentUser as unknown as UserLite | null) ?? null)
    tell(restored)
    return { auth, authMod }
  }
  let loaded: ReturnType<typeof load> | null = null
  const start = () => {
    loaded ??= load()
    return loaded
  }

  api = {
    available: true,
    async signInWithGoogle() {
      const { auth, authMod } = await start()
      const provider = new authMod.GoogleAuthProvider()
      let googleIdToken: string | null = null
      try {
        const result = await authMod.signInWithPopup(auth, provider)
        googleIdToken = authMod.GoogleAuthProvider.credentialFromResult(result)?.idToken ?? null
        const firebaseUser = result.user as unknown as UserLite
        let hd: string | null = null
        if (googleIdToken) {
          const token = await firebaseUser.getIdToken()
          const session = await startShareSession(token, googleIdToken)
          if (session.ok) {
            hd = session.value.hd
            await firebaseUser.getIdToken(true)
          } else {
            // Without a session the Workspace is not confirmed: mark it, so the sheets say so rather than treat them as personal.
            const unsure = (await ofUser(firebaseUser, null)) ?? { uid: firebaseUser.uid, email: firebaseUser.email, hd: null }
            const marked: SignedIn = { ...unsure, sessionFailed: true }
            tell(marked)
            return marked
          }
        }
        const fresh = await ofUser(firebaseUser, hd)
        tell(fresh)
        return fresh
      } catch {
        return null
      }
    },
    async signOut() {
      const { auth, authMod } = await start()
      await authMod.signOut(auth)
      tell(null)
    },
    current: () => who,
    async idToken(force = false) {
      const { auth } = await start()
      await (auth.authStateReady as (() => Promise<void>) | undefined)?.()
      return auth.currentUser ? (auth.currentUser as unknown as UserLite).getIdToken(force) : null
    },
    whenChanged(listen) {
      heard.add(listen)
      listen(who)
      // Opening the Share sheet (and this) loads Firebase so a reload keeps the signed-in person and their Workspace.
      void start()
        .then(() => listen(who))
        .catch(() => {})
      return () => heard.delete(listen)
    },
  }
  return api
}
