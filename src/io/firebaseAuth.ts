/*
 * Firebase Auth (Google provider) for sharing. Loaded the first time someone signs in or opens a team link, so every
 * visitor does not download Firebase. This is not the Google Drive sign-in (`files/googleAuth.ts`).
 *
 * Sign-in order: the popup, Google's ID token from `credentialFromResult`, `POST /me/session`, then `getIdToken(true)`
 * so the new `hd` claim is in the token this app sends. `hd` is read back from the ID token on every load, so a reload
 * does not look like a personal account.
 */

import { startShareSession } from './share.ts'
import { SignInError, signInErrorReason } from './signInError.ts'
import { noteSignIn } from './signInNote.ts'
import { pageStorage } from './storage.ts'
import type { StorageLike } from './storage.ts'

export type SignedIn = {
  uid: string
  email: string | null
  /** Google's hosted domain, when the account is a Workspace one. */
  hd: string | null
  /** Set when the confirm of the Workspace (`POST /me/session`) did not go through at sign-in: the account may still be a Workspace one, and the sheets say so rather than treat it as personal. */
  sessionFailed?: true
  personalGoogle?: true
}

/** Names a sign-in by its account and its Workspace. */
export const ownerOf = (who: SignedIn | null): string | null => (who === null ? null : `${who.uid} ${who.hd}`)

export type AuthApi = {
  available: boolean
  /** Returns null when the person closed the window. Throws a `SignInError` when the sign-in did not finish for another reason. */
  signInWithGoogle(): Promise<SignedIn | null>
  /** Throws when the sign-out did not go through. */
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
  noteSignIn(next !== null)
  for (const listen of heard) listen(next)
}

/** Calls `listen` on later changes, like `whenChanged`, without loading Firebase. Returns a function that stops it. */
export function onSignInChange(listen: (who: SignedIn | null) => void): () => void {
  heard.add(listen)
  return () => void heard.delete(listen)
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

/** Where the note of a sign-in left unconfirmed is kept, so a reload does not make a doubtful account look personal. */
const UNSURE = 'sruja:auth:unsure'

/** Whether the last sign-in left this person's Workspace unconfirmed. Kept where the browser keeps its notes, under this person's id: claims that say nothing of a Workspace are not, by themselves, a personal account — and a note is nobody's but its own. */
export function leftUnsure(storage: StorageLike = pageStorage(), uid: string): boolean {
  return storage.getItem(UNSURE) === uid
}

/** Writes the note of a sign-in whose confirm did not go through, or takes it away when the Workspace is confirmed or the person signs out. A browser that keeps no notes still tells the truth for this visit. */
export function noteUnsure(storage: StorageLike = pageStorage(), uid: string, unsure: boolean): void {
  try {
    if (unsure) storage.setItem(UNSURE, uid)
    else storage.removeItem(UNSURE)
  } catch {
    // The note is not worth a broken page.
  }
}

async function ofUser(user: UserLite | null, hdHint?: string | null): Promise<SignedIn | null> {
  if (!user) return null
  const claims = await user
    .getIdTokenResult()
    .then((result) => result.claims)
    .catch(() => null)
  const hd = (claims && hdOf(claims)) ?? hdHint ?? null
  // The claims say nothing of a Workspace: a personal account — unless this person's last sign-in left its confirm unfinished.
  if (hd !== null) return { uid: user.uid, email: user.email, hd }
  return { uid: user.uid, email: user.email, hd, ...(leftUnsure(pageStorage(), user.uid) ? { sessionFailed: true } : claims?.personalGoogle === true ? { personalGoogle: true } : {}) }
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
    loaded ??= load().catch((error: unknown) => {
      // Keeping the rejected promise would make every later try repeat it until a reload.
      loaded = null
      throw error
    })
    return loaded
  }

  api = {
    available: true,
    async signInWithGoogle() {
      const { auth, authMod } = await start().catch(() => {
        throw new SignInError('no-connection')
      })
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
            // Confirmed: the doubt of a sign-in before this one is taken away.
            noteUnsure(pageStorage(), firebaseUser.uid, false)
            hd = session.value.hd
            await firebaseUser.getIdToken(true)
          } else {
            // Without a session the Workspace is not confirmed: the note is left under this person's id, so a
            // reload — and every later word of the sign-in — says so rather than treat them as personal.
            noteUnsure(pageStorage(), firebaseUser.uid, true)
          }
        }
        const fresh = await ofUser(firebaseUser, hd)
        tell(fresh)
        return fresh
      } catch (error) {
        const reason = signInErrorReason(error)
        if (reason === 'closed') return null
        throw new SignInError(reason)
      }
    },
    async signOut() {
      const { auth, authMod } = await start()
      await authMod.signOut(auth)
      // Signing out ends the doubt with it: the next sign-in is asked of its own.
      noteUnsure(pageStorage(), who?.uid ?? '', false)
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
