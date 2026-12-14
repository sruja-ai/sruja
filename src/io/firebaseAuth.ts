/*
 * Firebase Auth (Google provider) for sharing: who owns a link and which Workspace they belong to. This is not the
 * Google Drive sign-in (`files/googleAuth.ts`): that one holds a Drive access token in memory and is not stored. Here
 * the Firebase SDK keeps its own session; no Google API token is stored by this app.
 */

export type SignedIn = {
  uid: string
  email: string | null
  /** Google's hosted domain, when the account is a Workspace one. Copied onto the Firebase user by POST /me/session. */
  hd: string | null
}

export type AuthApi = {
  signInWithGoogle(): Promise<SignedIn | null>
  signOut(): Promise<void>
  current(): SignedIn | null
  /** A Firebase ID token to send as `Authorization: Bearer …`. `true` refreshes after /me/session. */
  idToken(force?: boolean): Promise<string | null>
  /** Google's ID token from the sign-in popup, only right after signInWithGoogle. */
  lastGoogleIdToken(): string | null
  whenChanged(heard: (who: SignedIn | null) => void): () => void
}

let auth: AuthApi | null = null
const heard = new Set<(who: SignedIn | null) => void>()

export function firebaseAuth(): AuthApi {
  return auth ?? offline()
}

/** Nothing is set up: sharing still works for anonymous links; team mode stays off. */
function offline(): AuthApi {
  return {
    async signInWithGoogle() {
      return null
    },
    async signOut() {},
    current: () => null,
    async idToken() {
      return null
    },
    lastGoogleIdToken: () => null,
    whenChanged: () => () => {},
  }
}

/** Wires the real SDK. Called from the app when the Firebase config is present. */
export function firebaseAuthIs(api: AuthApi): void {
  auth = api
}

export function saySignedIn(who: SignedIn | null): void {
  for (const listen of heard) listen(who)
  void who
}

