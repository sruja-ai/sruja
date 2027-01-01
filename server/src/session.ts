import type { GithubAccount } from './githubAccount.ts'
import type { Who } from './http.ts'
import type { SignInNotice, SignInProvider } from './signInNotice.ts'

/*
 * `POST /me/session`: the app has just signed in to Firebase with Google, and still holds Google's ID token from that
 * popup. It hands both in so the service can copy the Google `hd` (Workspace domain) onto **this** Firebase user as a
 * custom claim. The Google token is not a Drive access token, and this is not the Drive sign-in: the two stay apart.
 *
 * A GitHub sign-in hands in GitHub's access token instead. The service asks GitHub for the account and its verified
 * address, and keeps those two as claims. The token itself is not kept.
 *
 * The caller is only ever the Firebase user in the bearer. Never match by email; never create a user — Firebase
 * sign-in has already done that. The one exception is `joinGithub`, for a sign-in that Firebase refused because its
 * address already belongs to a Google user.
 */

/** A Firebase ID token in `Authorization: Bearer …`, and Google's ID token from the sign-in popup. */
export type SessionRequest = {
  bearer: string | null
  googleIdToken?: string
  githubAccessToken?: string
}

export type SessionOk = { uid: string; hd: string | null }
export type SessionReply = { ok: true; value: SessionOk } | { ok: false; error: 'word' | 'email' }

/** What the session needs of Firebase and of Google, so a test can stand in for both. */
export type SessionDeps = {
  /** Who the Firebase ID token is for, or nothing when it does not verify. */
  verifyFirebase(bearer: string): Promise<Who | null>
  /** What Google's ID token says, checked against the Firebase Google provider's client id. The address is there only when Google verified it. */
  verifyGoogle(googleIdToken: string): Promise<{ sub: string; hd?: string; email?: string } | null>
  /** Who GitHub's access token belongs to. Absent where GitHub sign-in is off. */
  verifyGithub?(accessToken: string): Promise<GithubAccount | null>
  /** The Firebase user, or nothing when there is none. Never created here. */
  findUser(uid: string): Promise<{ email?: string; emailVerified?: boolean; providerData: { providerId: string; uid: string }[]; customClaims?: Record<string, unknown> } | null>
  setCustomClaims(uid: string, claims: Record<string, unknown>): Promise<void>
  /** Joins GitHub sign-ins to Google users. Absent where the service cannot tell which OAuth app a token is for. */
  joining?: {
    /** The enabled Firebase user with this address, or nothing when there is none. */
    findByEmail(email: string): Promise<{ uid: string; email?: string; emailVerified: boolean; providerData: { providerId: string; uid: string; email?: string }[] } | null>
    linkGithub(uid: string, githubId: string): Promise<void>
  }
  /** Tells the owner that a sign-in was added to an account they already had. Absent where no email is set up. */
  noticeSignInAdded?: SignInNotice
}

/** The app gives up on a session post after 10 seconds, so the wait for an email ends before that. */
const ANSWER_WITHIN_MS = 8500
const SHORTEST_WAIT_MS = 500

/** Tells the owner about an added sign-in, and waits for the email only as long as the app still waits for the answer. */
async function tellOwner(deps: SessionDeps, email: string, added: SignInProvider, startedAt: number): Promise<void> {
  if (!deps.noticeSignInAdded) return
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, Math.max(SHORTEST_WAIT_MS, ANSWER_WITHIN_MS - (Date.now() - startedAt)))
  })
  await Promise.race([deps.noticeSignInAdded(email, added), late])
  clearTimeout(timer)
}

/**
 * Adds a GitHub sign-in to the Google user with the same address, so that either opens the one account. Both Google and
 * GitHub must have verified the address, and it must be the primary one on GitHub. Refuses with `email` when GitHub has
 * no verified primary address, and with `word` for everything else. A GitHub sign-in still opens no Workspace link.
 */
export async function joinGithub(accessToken: string, deps: SessionDeps): Promise<{ ok: true } | { ok: false; error: 'word' | 'email' }> {
  if (!deps.verifyGithub || !deps.joining) return { ok: false, error: 'word' }
  const startedAt = Date.now()
  const github = await deps.verifyGithub(accessToken)
  if (!github) return { ok: false, error: 'word' }
  if (!github.email) return { ok: false, error: 'email' }

  const isSameEmail = (email: string | undefined) => email?.toLowerCase() === github.email
  const user = await deps.joining.findByEmail(github.email)
  const google = user?.providerData.filter((one) => one.providerId === 'google.com') ?? []
  if (!user || !user.emailVerified || !isSameEmail(user.email) || google.length !== 1 || !isSameEmail(google[0]!.email)) return { ok: false, error: 'word' }

  const linked = user.providerData.find((one) => one.providerId === 'github.com')
  // Another GitHub account is there already. Replacing it would take that sign-in away from the person.
  if (linked && linked.uid !== github.id) return { ok: false, error: 'word' }
  if (!linked) {
    await deps.joining.linkGithub(user.uid, github.id)
    await tellOwner(deps, github.email, 'GitHub', startedAt)
  }
  return { ok: true }
}

/**
 * Confirms the account behind a sign-in and writes its claims. Refuses with `word` when a token is missing or is for
 * another account, and with `email` when the GitHub account has no verified primary address.
 */
export async function startSession(request: SessionRequest, deps: SessionDeps, now: () => number = Date.now): Promise<SessionReply> {
  const startedAt = Date.now()
  const bearer = request.bearer
  if (request.githubAccessToken && !request.googleIdToken) return startGithubSession(bearer, request.githubAccessToken, deps, now)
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
  // The first Google sign-in on an account that GitHub opened before.
  const isGoogleAdded = kept.githubSub !== undefined && kept.hdSub === undefined && kept.personalGoogleSub === undefined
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
  // The address of this Google account, since Firebase keeps the first one. Empty when Google verified none, so that the
  // address Firebase holds is not trusted in its place.
  kept.googleEmail = google.email ?? ''
  await deps.setCustomClaims(caller.uid, kept)
  // Sent to the address the account has now. The one GitHub confirmed may be old, and belong to someone else since.
  if (isGoogleAdded && user.email && user.emailVerified) await tellOwner(deps, user.email, 'Google', startedAt)
  return { ok: true, value: { uid: caller.uid, hd: hd ?? null } }
}

async function startGithubSession(bearer: string | null, accessToken: string, deps: SessionDeps, now: () => number): Promise<SessionReply> {
  if (!bearer || !deps.verifyGithub) return no()
  const caller = await deps.verifyFirebase(bearer)
  if (!caller || caller.signInProvider !== 'github.com') return no()

  const github = await deps.verifyGithub(accessToken)
  if (!github) return no()

  // The numeric ID must be the one Firebase linked to this user. A token of any other account changes nothing.
  const user = await deps.findUser(caller.uid)
  const linked = user?.providerData.find((one) => one.providerId === 'github.com')
  if (!user || !linked || linked.uid !== github.id) return no()

  const kept = { ...(user.customClaims ?? {}) }
  delete kept.githubSub
  delete kept.githubEmail
  delete kept.githubCheckedAt
  if (github.email) {
    kept.githubSub = github.id
    kept.githubEmail = github.email
    kept.githubCheckedAt = Math.floor(now() / 1000)
  }
  // Written without an address too, so one that is no longer verified stops giving access.
  await deps.setCustomClaims(caller.uid, kept)
  return github.email ? { ok: true, value: { uid: caller.uid, hd: null } } : { ok: false, error: 'email' }
}

/** One error word for every refusal: a missing piece, a bad token, or a Google account that is not this user's. */
function no(): SessionReply {
  return { ok: false, error: 'word' }
}
