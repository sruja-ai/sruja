/*
 * Firebase Auth (Google and GitHub) for sharing. Loaded the first time someone signs in or opens a team link, so every
 * visitor does not download Firebase. This is not the Google Drive sign-in (`files/googleAuth.ts`).
 *
 * Sign-in order: the popup, Google's ID token from `credentialFromResult`, `POST /me/session`, then `getIdToken(true)`
 * so the new `hd` claim is in the token this app sends. `hd` is read back from the ID token on every load, so a reload
 * does not look like a personal account. GitHub has the same order with its access token, and never has a Workspace.
 */

import type { Auth } from 'firebase/auth'
import { noConnectionError } from './signInError.ts'
import type { SignInProvider } from './signInError.ts'
import { noteSignIn } from './signInNote.ts'
import { pageStorage } from './storage.ts'

export type SignedIn = {
  uid: string
  email: string | null
  /** Google's hosted domain, when the account is a Workspace one. */
  hd: string | null
  /** Set when the confirm of the Workspace (`POST /me/session`) did not go through at sign-in: the account may still be a Workspace one, and the sheets say so rather than treat it as personal. */
  sessionFailed?: true
  personalGoogle?: true
  /** Set for a GitHub sign-in, and while the provider cannot be read. Without it the sign-in is Google's. */
  provider?: 'github' | 'unknown'
  /** Set when the service has confirmed the GitHub account and its address. */
  personalGithub?: true
  /** Set when both Google and GitHub open this account. */
  hasBothProviders?: true
}

/**
 * Names a sign-in by its account, its Workspace and its provider. Compare this, not `uid`, to know whether an answer still
 * belongs to who is signed in: one account can have both providers, with different access. Compare `uid` for who owns something.
 */
export const ownerOf = (who: SignedIn | null): string | null => (who === null ? null : `${who.uid} ${who.hd}${who.provider ? ` ${who.provider}` : ''}`)

/** Whether the service has confirmed this as a personal account, which can use links for named people only. */
export const isPersonalAccount = (who: Pick<SignedIn, 'personalGoogle' | 'personalGithub'>): boolean => who.personalGoogle === true || who.personalGithub === true

/** Whether this account can use team links of any kind. */
export const canUseTeamLinks = (who: SignedIn | null): who is SignedIn => who !== null && (Boolean(who.hd) || isPersonalAccount(who))

/** Whether the share service takes this sign-in for a sealed put: a Google sign-in as it stands, or a GitHub one the service has confirmed. Anyone else — nobody, or a GitHub sign-in without its confirm — shares as a guest, with the check. */
export const sealsWithSignIn = (who: Pick<SignedIn, 'provider' | 'personalGithub'> | null): boolean =>
  who !== null && (who.provider === 'github' ? who.personalGithub === true : who.provider !== 'unknown')

export type AuthApi = {
  available: boolean
  /** Load the provider code before offering popup buttons. In-memory adapters need no preparation. */
  prepareSignIn?(): Promise<void>
  /** Returns null when the person closed the window. Throws a `SignInError` when the sign-in did not finish for another reason. */
  signInWithGoogle(): Promise<SignedIn | null>
  /** The same as `signInWithGoogle`. An account without a verified primary address is signed out again and throws. */
  signInWithGithub(): Promise<SignedIn | null>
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

function wire(): AuthApi {
  const config = settings()
  if (!config) {
    api = {
      available: false,
      async signInWithGoogle() {
        return null
      },
      async signInWithGithub() {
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

  let auth: Auth
  /** Set with `auth`, when Firebase has loaded. */
  let ofUser: typeof import('./accountClaims.ts').ofUser
  let signInsRunning = 0
  /** Settles when the sign-ins that are running have ended. */
  let signInsEnded: Promise<unknown> = Promise.resolve()
  /** Whether Firebase has another user or token that listeners are told of only when the sign-in here ends. */
  let isChangeHeld = false
  /** Counts the changes held back, and how many of them the last read has seen. */
  let heldChanges = 0
  let heldChangesRead = 0
  let newestRead: Promise<SignedIn | null> = Promise.resolve(null)
  /** Reads who Firebase has signed in now, without telling the listeners. */
  const readCurrentUser = async (hdHint: string | null = null, uid = auth.currentUser?.uid): Promise<SignedIn | null> => {
    heldChangesRead = heldChanges
    const next = await ofUser(auth.currentUser, auth.currentUser?.uid === uid ? hdHint : null)
    // Another user or token can arrive during the read, which then describes the one before it.
    return heldChangesRead === heldChanges ? next : readCurrentUser(hdHint, uid)
  }
  /**
   * Reads who Firebase has signed in now and tells the listeners if that changed, or always with `isNewSignIn`. Only the
   * newest read tells, and an older one returns what that finds. `hdHint` is the Workspace the service just gave for this user.
   */
  const tellCurrentUser = (hdHint: string | null = null, isNewSignIn = false): Promise<SignedIn | null> => {
    const read: Promise<SignedIn | null> = readCurrentUser(hdHint).then((next) => {
      if (read !== newestRead) return newestRead
      // Also when nothing changed: the note can still say that someone is signed in after their session is gone.
      noteSignIn(next !== null)
      if (isNewSignIn || JSON.stringify(next) !== JSON.stringify(who)) tell(next)
      return next
    })
    newestRead = read
    return read
  }

  const load = async () => {
    // The sign-in code comes with Firebase, not on the press: a browser can block a popup that opens long after it.
    const [{ initializeApp, getApps, getApp }, authMod, signInMod] = await Promise.all([import('firebase/app'), import('firebase/auth'), import('./confirmSignIn.ts')])
    const app = getApps().length ? getApp() : initializeApp(config)
    auth = 'clients' in globalThis && 'registration' in globalThis
      ? authMod.initializeAuth(app, { persistence: authMod.indexedDBLocalPersistence })
      : authMod.getAuth(app)
    ofUser = signInMod.ofUser
    // `onAuthStateChanged` reports only another uid. Another tab can sign the same uid in with the other provider. This one also runs on each hourly refresh.
    auth.onIdTokenChanged((user) => {
      // A sign-in here is told once, when the service has answered. Until then its Workspace is unknown, and a GitHub account can still be refused.
      if (signInsRunning === 0 || !user) void tellCurrentUser()
      else {
        isChangeHeld = true
        heldChanges++
      }
    })
    // A saved session comes back on its own in the background. Wait for it, or a reload looks signed out.
    await auth.authStateReady()
    await tellCurrentUser()
    return { authMod, ...signInMod }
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

  const holdChanges = (): void => {
    isChangeHeld = true
    // Firebase has saved the session already, so a reload before the service answers must find it.
    noteSignIn(true)
  }

  const signIn = async (provider: SignInProvider): Promise<SignedIn | null> => {
    const { authMod, confirmSignIn } = await start().catch(() => {
      throw noConnectionError(provider)
    })
    signInsRunning++
    const signingIn = confirmSignIn(provider, { auth, authMod, holdChanges, readCurrentUser, tellCurrentUser }).finally(() => {
      if (--signInsRunning > 0) return
      isChangeHeld = false
      if (heldChangesRead !== heldChanges) void tellCurrentUser()
    })
    signInsEnded = Promise.allSettled([signInsEnded, signingIn])
    return signingIn
  }

  api = {
    available: true,
    async prepareSignIn() { await start() },
    signInWithGoogle: () => signIn('google'),
    signInWithGithub: () => signIn('github'),
    async signOut() {
      const { authMod, noteUnsure } = await start()
      await authMod.signOut(auth)
      // Signing out ends the doubt with it: the next sign-in is asked of its own.
      noteUnsure(pageStorage(), who?.uid ?? '', false)
      await tellCurrentUser()
    },
    current: () => who,
    async idToken(force = false) {
      await start()
      await auth.authStateReady()
      // Callers compare `current()` to know whose token this is, so it is given out only once the listeners know of that user.
      for (let isForced = force; ; isForced = false) {
        if (isChangeHeld) await signInsEnded
        const read = newestRead
        await read
        const token = (await auth.currentUser?.getIdToken(isForced)) ?? null
        if (read === newestRead && !isChangeHeld) return token
      }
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
