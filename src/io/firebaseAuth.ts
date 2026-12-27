/*
 * Firebase Auth (Google and GitHub) for sharing. Loaded the first time someone signs in or opens a team link, so every
 * visitor does not download Firebase. This is not the Google Drive sign-in (`files/googleAuth.ts`).
 *
 * Sign-in order: the popup, Google's ID token from `credentialFromResult`, `POST /me/session`, then `getIdToken(true)`
 * so the new `hd` claim is in the token this app sends. `hd` is read back from the ID token on every load, so a reload
 * does not look like a personal account. GitHub has the same order with its access token, and never has a Workspace.
 */

import type { AuthProvider, UserCredential } from 'firebase/auth'
import { startShareSession } from './share.ts'
import type { SignInProof } from './share.ts'
import { SignInError, signInErrorReason } from './signInError.ts'
import type { SignInProvider } from './signInError.ts'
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
  /** Set for a GitHub sign-in. Without it the sign-in is Google's. */
  provider?: 'github'
  /** Set when the service has confirmed the GitHub account and its address. */
  personalGithub?: true
}

/**
 * Names a sign-in by its account, its Workspace and its provider. Compare this, not `uid`, to know whether an answer still
 * belongs to who is signed in: one account can have both providers, with different access. Compare `uid` for who owns something.
 */
export const ownerOf = (who: SignedIn | null): string | null => (who === null ? null : `${who.uid} ${who.hd}${who.provider === 'github' ? ' github' : ''}`)

/** Whether the service has confirmed this as a personal account, which can use links for named people only. */
export const isPersonalAccount = (who: Pick<SignedIn, 'personalGoogle' | 'personalGithub'>): boolean => who.personalGoogle === true || who.personalGithub === true

/** Whether this account can use team links of any kind. */
export const canUseTeamLinks = (who: SignedIn | null): who is SignedIn => who !== null && (Boolean(who.hd) || isPersonalAccount(who))

export type AuthApi = {
  available: boolean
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

/** Reads a GitHub sign-in. Google's claims can remain on the same user and are ignored. Only the address the service confirmed is used. */
function githubAccountOf(uid: string, { githubSub, githubEmail, githubCheckedAt }: Record<string, unknown>): SignedIn {
  const email = typeof githubEmail === 'string' && githubEmail !== '' ? githubEmail : null
  const isConfirmed = email !== null && typeof githubSub === 'string' && githubSub !== '' && typeof githubCheckedAt === 'number' && !leftUnsure(pageStorage(), uid)
  return { uid, email, hd: null, provider: 'github', ...(isConfirmed ? { personalGithub: true } : { sessionFailed: true }) }
}

async function ofUser(user: UserLite | null, hdHint?: string | null): Promise<SignedIn | null> {
  if (!user) return null
  const claims = await user
    .getIdTokenResult()
    .then((result) => result.claims)
    .catch(() => null)
  // Claims that could not be read say nothing new about the person already signed in.
  if (!claims && hdHint === undefined && who?.uid === user.uid) return who
  if (claims && (claims.firebase as { sign_in_provider?: unknown } | undefined)?.sign_in_provider === 'github.com') return githubAccountOf(user.uid, claims)
  const hd = (claims && hdOf(claims)) ?? hdHint ?? null
  // The claims say nothing of a Workspace: a personal account — unless this person's last sign-in left its confirm unfinished.
  if (hd !== null) return { uid: user.uid, email: user.email, hd }
  return { uid: user.uid, email: user.email, hd, ...(leftUnsure(pageStorage(), user.uid) ? { sessionFailed: true } : claims?.personalGoogle === true ? { personalGoogle: true } : {}) }
}

type AuthModule = typeof import('firebase/auth')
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

  let signInsRunning = 0
  let startedReads = 0
  let newestTold = 0
  /** Reads who a Firebase user is and tells the listeners if that changed, or always with `isNewSignIn`. A read older than the last one told is dropped. */
  const tellUser = async (user: unknown, hdHint?: string | null, isNewSignIn = false): Promise<SignedIn | null> => {
    const read = ++startedReads
    const next = await ofUser(user as UserLite | null, hdHint)
    if (read > newestTold) {
      newestTold = read
      if (isNewSignIn || JSON.stringify(next) !== JSON.stringify(who)) tell(next)
    }
    return next
  }

  const load = async () => {
    const [{ initializeApp, getApps, getApp }, authMod] = await Promise.all([import('firebase/app'), import('firebase/auth')])
    const app = getApps().length ? getApp() : initializeApp(config)
    const auth = authMod.getAuth(app)
    // `onAuthStateChanged` reports only another uid. Another tab can sign the same uid in with the other provider. This one also runs on each hourly refresh.
    auth.onIdTokenChanged((user) => {
      // A sign-in here is told once, when the service has answered. Until then its Workspace is unknown, and a GitHub account can still be refused.
      if (signInsRunning === 0) void tellUser(user)
    })
    // A saved session comes back on its own in the background. Wait for it, or a reload looks signed out.
    await (auth.authStateReady as (() => Promise<void>) | undefined)?.()
    await tellUser(auth.currentUser)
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

  /** Signs in and has the service confirm the account. The rules for the result are the same for both providers. */
  const signIn = async (provider: SignInProvider): Promise<SignedIn | null> => {
    const { auth, authMod } = await start().catch(() => {
      throw new SignInError('no-connection', provider)
    })
    const isGithub = provider === 'github'
    const { authProvider, proofOf } = isGithub ? githubSetup(authMod) : googleSetup(authMod)
    let firebaseUser: UserLite | null = null
    try {
      signInsRunning++
      const result = await authMod.signInWithPopup(auth, authProvider)
      firebaseUser = result.user as unknown as UserLite
      const proof = proofOf(result)
      let hd: string | null = null
      if (proof) {
        const token = await firebaseUser.getIdToken()
        const session = await startShareSession(token, proof)
        if (session.ok) {
          // Confirmed: the doubt of a sign-in before this one is taken away.
          noteUnsure(pageStorage(), firebaseUser.uid, false)
          hd = session.value.hd
          await firebaseUser.getIdToken(true)
        } else if (isGithub && session.reason === 'email') {
          // The service gives this account no access, so it must not look signed in.
          await authMod.signOut(auth)
          noteUnsure(pageStorage(), firebaseUser.uid, false)
          await tellUser(null)
          throw new SignInError('unverified-email', provider)
        } else {
          // Without a session the Workspace is not confirmed: the note is left under this person's id, so a
          // reload — and every later word of the sign-in — says so rather than treat them as personal.
          noteUnsure(pageStorage(), firebaseUser.uid, true)
        }
      }
      return await tellUser(firebaseUser, hd, true)
    } catch (error) {
      if (error instanceof SignInError) throw error
      // The listener was held back, so tell who is signed in now.
      await tellUser(auth.currentUser)
      const reason = signInErrorReason(error)
      if (reason === 'closed') return null
      throw new SignInError(reason === 'use-google' && !isGithub ? 'unknown' : reason, provider)
    } finally {
      signInsRunning--
    }
  }

  api = {
    available: true,
    signInWithGoogle: () => signIn('google'),
    signInWithGithub: () => signIn('github'),
    async signOut() {
      const { auth, authMod } = await start()
      await authMod.signOut(auth)
      // Signing out ends the doubt with it: the next sign-in is asked of its own.
      noteUnsure(pageStorage(), who?.uid ?? '', false)
      await tellUser(null)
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
