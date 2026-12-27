import type { Who } from './http.ts'

/*
 * `POST /me/session`: the app has just signed in to Firebase with Google, and still holds Google's ID token from that
 * popup. It hands both in so the service can copy the Google `hd` (Workspace domain) onto **this** Firebase user as a
 * custom claim. The Google token is not a Drive access token, and this is not the Drive sign-in: the two stay apart.
 *
 * The caller is only ever the Firebase user in the bearer. Never match by email; never create a user — Firebase
 * sign-in has already done that.
 */

/** A Firebase ID token in `Authorization: Bearer …`, and Google's ID token from the sign-in popup. */
export type SessionRequest = {
  bearer: string | null
  googleIdToken: string | undefined
}

export type SessionOk = { uid: string; hd: string | null }
export type SessionReply = { ok: true; value: SessionOk } | { ok: false; error: 'word' }

/** What the session needs of Firebase and of Google, so a test can stand in for both. */
export type SessionDeps = {
  /** Who the Firebase ID token is for, or nothing when it does not verify. */
  verifyFirebase(bearer: string): Promise<Who | null>
  /** What Google's ID token says, checked against the Firebase Google provider's client id. */
  verifyGoogle(googleIdToken: string): Promise<{ sub: string; hd?: string } | null>
  /** The Firebase user, or nothing when there is none. Never created here. */
  findUser(uid: string): Promise<{ providerData: { providerId: string; uid: string }[]; customClaims?: Record<string, unknown> } | null>
  setCustomClaims(uid: string, claims: Record<string, unknown>): Promise<void>
}

export async function startSession(request: SessionRequest, deps: SessionDeps): Promise<SessionReply> {
  const bearer = request.bearer
  const googleIdToken = request.googleIdToken
  if (!bearer || !googleIdToken) return no()

  const caller = await deps.verifyFirebase(bearer)
  if (!caller) return no()

  const google = await deps.verifyGoogle(googleIdToken)
  if (!google) return no()

  // The Google account must be the one Firebase already linked to this user. An email that looks right is not enough.
  const user = await deps.findUser(caller.uid)
  const linked = user?.providerData.find((one) => one.providerId === 'google.com')
  if (!user || !linked || linked.uid !== google.sub) return no()

  const hd = typeof google.hd === 'string' && google.hd !== '' ? google.hd : undefined
  // `setCustomUserClaims` replaces the whole map, so keep any claim added later and refresh only the account claims.
  const kept = { ...(user.customClaims ?? {}) }
  delete kept.hd
  delete kept.hdSub
  delete kept.personalGoogle
  delete kept.personalGoogleSub
  if (hd) {
    kept.hd = hd
    kept.hdSub = google.sub
  } else if (google.hd === undefined) {
    kept.personalGoogle = true
    kept.personalGoogleSub = google.sub
  }
  await deps.setCustomClaims(caller.uid, kept)
  return { ok: true, value: { uid: caller.uid, hd: hd ?? null } }
}

/** One error word for every refusal: a missing piece, a bad token, or a Google account that is not this user's. */
function no(): SessionReply {
  return { ok: false, error: 'word' }
}
