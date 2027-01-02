import type { chatReviews } from './chatReviews.ts'
import { EDIT_HEADER, PROOF_HEADER, SHARE_ID, VERSION_HEADER } from '../../src/io/shareProtocol.ts'
import type { LiveStatus } from '../../src/io/liveSession.ts'
import type { CardDrawer } from './card/drawer.ts'
import type { SlackProvider } from './slackProvider.ts'
import type { TeamsServiceProvider } from './teamsReviewAuth.ts'
import type { ShareRecord, ShareStore } from './records.ts'
import { allowedFrom, reply } from './http.ts'
import { privatePlans } from './routes/plans.ts'
import { teamAccess } from './routes/access.ts'
import { cancelTeam } from './routes/cancel.ts'
import { teamDependants } from './routes/dependants.ts'
import { searchDirectory, teamListing } from './routes/directory.ts'
import { teamFeedback } from './routes/feedback.ts'
import { teamHooks } from './routes/hooks.ts'
import { teamLive } from './routes/live.ts'
import { answerConfig } from './routes/session.ts'
import { markNoticesRead, myNotices } from './routes/notices.ts'
import { reviewsWaiting, teamReview } from './routes/review.ts'
import { slackCallback, teamSlack } from './routes/slack.ts'
import { teamTeams, teamsCallback } from './routes/teams.ts'
import { answerSealed } from './routes/share.ts'
import { answerShowcase, isShowcasePath, type ShowcaseConfig } from './routes/showcase.ts'
import { putTeam, signInForTeam, teamHead, teamOpen, teamOneVersion, teamVersions, teamWatch } from './routes/team.ts'

/*
 * Anyone with the link can fetch an encrypted snapshot from the service. The link holds the
 * decryption key. A signed-in publisher can also have an ownership record for My links.
 * Team links require Google Workspace sign-in. The service can read those diagrams and keeps their
 * versions in Firestore for teammates in the publisher’s Workspace.
 */

/** The part of a bucket that the service uses. */
export type ObjectStore = {
  put(key: string, value: ArrayBuffer, options?: { customMetadata?: Record<string, string>; httpMetadata?: { contentType?: string } }): Promise<unknown>
  head(key: string): Promise<{ customMetadata: Record<string, string> } | null>
  get(key: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer>; customMetadata: Record<string, string> } | null>
  delete(key: string): Promise<unknown>
}

export type Env = {
  RESTRICTED?: (request: Request, env: Env, allowed: ReturnType<typeof allowedFrom>, now: () => number) => Promise<Response>
  ASSISTANT?: (request: Request, env: Env, allowed: ReturnType<typeof allowedFrom>, at: number) => Promise<Response>
  MCP?: { issuer: string; db: import('./shareDb.ts').ShareDb; handle: (request: Request, env: Env, allowed: ReturnType<typeof allowedFrom>, at: number) => Promise<Response> }
  SHARES: ObjectStore
  /** Counts the shares made from one address, where one is bound. `max` is where a key of the caller's stops; without it, twenty. */
  UPLOADS?: { limit(options: { key: string; max?: number }): Promise<{ success: boolean }> }
  /** The pages that may use this service from a browser, one origin each, separated by commas. */
  ALLOWED_ORIGINS?: string
  SHARE_DAYS?: string
  /**
   * The two halves of the check that a person asked. With both, every put is checked. With neither, a put is kept only
   * where every page that may write is on this machine. With one, nothing is kept.
   */
  TURNSTILE_SITE_KEY?: string
  TURNSTILE_SECRET_KEY?: string
  /** When set, a proof must name this host as the page that asked; when unset, any host the site key is used on counts. */
  TURNSTILE_HOSTNAME?: string
  /**
   * The address a request came from, as the running platform sees it. On Cloud Run the front end appends the real
   * client to the right end of `X-Forwarded-For`; anything earlier can be named by the caller. Checked against the
   * deployed service before it is trusted.
   */
  clientAddress(request: Request): string
  /**
   * Who is sending `Authorization: Bearer <Firebase ID token>`, if anyone. `authTime` is the seconds since the epoch
   * of their last sign-in. A token that does not verify (including a revoked one) is nothing.
   */
  verifyFirebase?: (token: string) => Promise<{ uid: string; hd?: string; personalGoogle?: boolean; personalGithub?: boolean; authTime?: number; signInProvider?: string; email?: string; emailVerified?: boolean } | null>
  /** Owned and team links. Without it, only anonymous sealed shares are kept. */
  RECORDS?: ShareStore
  /** Account-only target plans, separate from link and team data. */
  PLAN_DB?: import('./shareDb.ts').ShareDb
  /** Tells a team link's chat channels: one post per webhook url. Wired in `main.ts` with `fetch`; tests stand in. */
  NOTIFY?: { post(url: string, text: string): Promise<boolean> }
  /** Whether people may write feedback. Reading it, and keeping it through a publish, work either way. */
  FEEDBACK_WRITES?: boolean
  /** Whether people may ask for the review of a version or decide on one. Reading reviews, and keeping them, work either way. */
  REVIEW_WRITES?: boolean
  /** Whether a new message is added to the notices of the people it is for. Reading them, and marking them read, work either way. */
  NOTICE_WRITES?: boolean
  /** Whether listing or publishing a listed link records which systems its blocks point at, and `/s/<name>/dependants` answers. */
  DEPENDANTS?: boolean
  /** Whether people may sign in with GitHub. `verifyFirebase` applies it; this one tells the app to offer the button. */
  GITHUB_SIGN_IN?: boolean
  /** Where the app lives, for the link a channel notice points at. */
  APP_ORIGIN?: string
  /** Whether a review assignment may be told to a reviewer in Slack. Off, every `/s/<name>/slack` path is a path that is not there. */
  CHAT_REVIEWS?: ReturnType<typeof chatReviews>
  SLACK_NOTIFY?: boolean
  SLACK_INTERACTIONS?: (request: Request, now: number, limiter?: Env['UPLOADS']) => Promise<Response>
  SLACK_EVENTS?: (request: Request, now: number) => Promise<Response>
  /**
   * Talks to Slack for a link's installation: the code of an install, a lookup by address, and one direct message. Wired in `main.ts` only
   * where both halves of the app's credentials are set; without it nothing is connected or sent.
   */
  SLACK?: SlackProvider
  /** The instance's drawer, for a picture drawn in the isolated worker. A test or the browser walk puts its own here; otherwise the first preview makes one. */
  CARD?: CardDrawer
  /** Where this service can be reached, for the page Slack sends the person back to after a connect. Without it no connect starts. */
  SLACK_CALLBACK_ORIGIN?: string
  /** Whether private Microsoft Teams review notifications are enabled. Off by default; every `/s/<name>/teams` route returns 404. */
  TEAMS_NOTIFY?: boolean
  /** Single-tenant Teams delivery transport and OIDC/PKCE auth provider. Unset until maintainer provisions credentials. */
  TEAMS?: TeamsServiceProvider
  verifyTeamsRecipientAddress?: (uid: string, email: string) => Promise<boolean>
  /** Clean HTTPS origin for `/teams/callback`. Without it no Teams connect or bind starts. */
  TEAMS_CALLBACK_ORIGIN?: string
  /** Whether an owner may stream their live diagram to readers of a team link. Off by default: the `/live` path is a path that is not there. */
  LIVE_SESSIONS?: boolean
  /** What the `/live` route asks of the live sessions of this instance. The whole of them is `live/liveHub.ts`, which `main.ts` wires with `LIVE_SESSIONS`; this file is type-checked with the page, which has no Node types. */
  LIVE?: { status(record: ShareRecord): Promise<LiveStatus> }
  /** Whether the owner of a live session may let one reader write for a while (`LIVE_CONTROL`). Off by default: the owner alone writes, and `/config` says nothing of it. */
  LIVE_CONTROL?: boolean
  /** Public diagram pages and emergency moderation controls behind `SHOWCASE`. Off by default. */
  SHOWCASE?: ShowcaseConfig
}

// Helpers the routes answer with, kept importable from here where they were first defined.
export { hookHostOk, hookMessage, noticeLink } from './words.ts'
export { signInIsFresh } from './routes/reader.ts'
export { watchingList } from './routes/session.ts'

const METHODS = 'GET, PUT, POST, DELETE, OPTIONS'
const HEADERS = `Content-Type, Authorization, ${EDIT_HEADER}, ${PROOF_HEADER}, ${VERSION_HEADER}`

export async function answer(request: Request, env: Env, now: () => number = Date.now): Promise<Response> {
  const allowed = allowedFrom(request, env)

  const { pathname } = new URL(request.url)

  if (request.method === 'OPTIONS') {
    if (isShowcasePath(pathname)) {
      const showcaseOptions = await answerShowcase(request, env, allowed, now(), pathname)
      if (showcaseOptions !== null) return showcaseOptions
    }
    return allowed
      ? reply(204, allowed, undefined, { 'Access-Control-Allow-Methods': METHODS, 'Access-Control-Allow-Headers': HEADERS, 'Access-Control-Max-Age': '86400' })
      : reply(204, null)
  }
  if ((pathname === '/assistant' || pathname === '/assistant/draw') && env.ASSISTANT) return env.ASSISTANT(request, env, allowed, now())
  if (env.MCP && (pathname === '/mcp' || pathname.startsWith('/mcp/') || pathname.startsWith('/.well-known/oauth-'))) {
    return env.MCP.handle(request, env, allowed, now())
  }
  if (env.RESTRICTED && (pathname === '/restricted' || pathname.startsWith('/restricted/'))) return env.RESTRICTED(request, env, allowed, now)
  if (pathname === '/config') return answerConfig(request, env, allowed)
  if (pathname === '/plans' || pathname.startsWith('/plans/')) return privatePlans(request, env, allowed, now(), pathname)
  if (pathname === '/directory' && request.method === 'GET') return searchDirectory(request, env, allowed, now)
  if (pathname === '/reviews' && request.method === 'GET') return reviewsWaiting(request, env, allowed, now())

  if (pathname === '/me/notices' && request.method === 'GET') return myNotices(request, env, allowed, now())
  if (pathname === '/me/notices/read' && request.method === 'POST') return markNoticesRead(request, env, allowed, now())

  const showcaseAnswer = await answerShowcase(request, env, allowed, now(), pathname)
  if (showcaseAnswer !== null) return showcaseAnswer

  // Slack's answer to a connect arrives at one fixed path, with no sign-in of ours: it is known by the state it carries.
  if (pathname === '/chat/interactions' && request.method === 'POST' && env.REVIEW_WRITES && env.CHAT_REVIEWS) {
    return env.CHAT_REVIEWS.interact(request, now(), env.UPLOADS).catch(() => reply(503, null))
  }
  if (pathname === '/slack/interactions' && request.method === 'POST' && env.SLACK_NOTIFY && env.REVIEW_WRITES && env.SLACK_INTERACTIONS) {
    return env.SLACK_INTERACTIONS(request, now(), env.UPLOADS).catch(() => reply(503, null))
  }
  if (pathname === '/slack/events' && request.method === 'POST' && env.SLACK_EVENTS) return env.SLACK_EVENTS(request, now())
  if (pathname === '/slack/callback') return env.SLACK_NOTIFY ? slackCallback(request, env, allowed, now()) : reply(404, allowed, { error: 'unknown' })
  if (pathname === '/teams/callback') return env.TEAMS_NOTIFY ? teamsCallback(request, env, allowed, now()) : reply(404, allowed, { error: 'unknown' })

  const route = /^\/s\/([^/]+)(\/(head|versions|watch|hooks|listing|access|feedback|review|cancel|dependants|slack|teams|live)|\/versions\/(\d+)|\/hooks\/(\d+))?$/.exec(pathname)
  const name = route?.[1]
  const sub = route?.[3]
  const old = route?.[4] ? Number(route[4]) : null
  const hookN = route?.[5] ? Number(route[5]) : null
  if (!name || (sub === 'dependants' && !env.DEPENDANTS) || (sub === 'slack' && !env.SLACK_NOTIFY) || (sub === 'teams' && !env.TEAMS_NOTIFY) || (sub === 'live' && !env.LIVE_SESSIONS)) return reply(404, allowed, { error: 'unknown' })
  if (!SHARE_ID.test(name)) return reply(400, allowed, { error: 'name' })
  // A browser is written through only from a page that was named. A request from nowhere in particular is not one.
  if (request.method !== 'GET' && request.headers.has('Origin') && !allowed) return reply(403, null, { error: 'origin' })

  // The team's small answers do not tell someone without a sign-in which ids are real. A watch, a channel, a listing or a
  // numbered version asked with no Authorization at all is answered as a name nothing was kept under, before any
  // look in Firestore — a write without a token would otherwise cost 401 on a live team link against 404 on an id
  // that is not there. The bare gets of head and the version list are answered that way further down, each with
  // their own look (or none).
  if ((sub === 'watch' || sub === 'hooks' || sub === 'listing' || sub === 'access' || sub === 'feedback' || sub === 'review' || sub === 'cancel' || sub === 'dependants' || sub === 'slack' || sub === 'teams' || sub === 'live' || old !== null || hookN !== null) && !request.headers.has('Authorization')) {
    return reply(404, allowed, { error: 'none' })
  }

  // Team links live in Firestore and are read by the server. Look the id up only when this request could be one:
  // it carries a Firebase token, or a JSON body. An anonymous sealed share never costs a Firestore read.
  // Writes always look in Firestore so an anonymous put cannot hide a team link. A get only looks when a token is
  // present: a bare GET of a team id then answers 404 `none`, the same as any other name nothing was kept under.
  const jsonBody = (request.headers.get('Content-Type') ?? '').includes('application/json')
  const isWrite = request.method === 'PUT' || request.method === 'DELETE'
  const mightBeTeam = request.headers.has('Authorization') || jsonBody || isWrite
  const record = mightBeTeam && env.RECORDS ? await env.RECORDS.get(name) : null
  const isTeam = record?.mode === 'team'
  const gone = record !== null && record.expiresAt.getTime() <= now()

  if (request.method === 'GET' && sub === 'head') return teamHead(request, env, record, gone, allowed, now)

  if (request.method === 'GET' && sub === 'versions') return teamVersions(request, env, name, record, gone, allowed, now)

  if (request.method === 'GET' && old !== null) return teamOneVersion(request, env, name, old, record, gone, allowed, now)

  if (sub === 'watch' && (request.method === 'PUT' || request.method === 'DELETE')) return teamWatch(request, env, name, record, gone, allowed, now)

  if (sub === 'hooks' || hookN !== null) {
    const answered = await teamHooks(request, env, name, record, gone, allowed, now, sub, hookN)
    if (answered !== null) return answered
  }

  if (sub === 'listing') {
    const answered = await teamListing(request, env, name, record, gone, allowed, now)
    if (answered !== null) return answered
  }

  if (sub === 'dependants' && request.method === 'GET') return teamDependants(request, env, record, allowed, now())

  if (sub === 'slack') return teamSlack(request, env, name, record, gone, allowed, now())

  if (sub === 'teams') return teamTeams(request, env, name, record, gone, allowed, now())

  if (sub === 'live' && request.method === 'GET') return teamLive(request, env, record, gone, allowed, now)

  if (sub === 'feedback') return teamFeedback(request, env, record, gone, allowed, now())

  if (sub === 'review') return teamReview(request, env, record, gone, allowed, now())

  if (sub === 'cancel' && request.method === 'POST') return cancelTeam(request, env, name, allowed, now())

  if (sub === 'access') {
    const answered = await teamAccess(request, env, name, record, gone, allowed, now)
    if (answered !== null) return answered
  }

  // Any method this file does not answer on the paths above — and any sub-path it does not know — is a path that is
  // not there.
  if (sub !== undefined || old !== null || hookN !== null) return reply(404, allowed, { error: 'unknown' })

  if (request.method === 'GET' && isTeam && record) return teamOpen(request, env, name, record, gone, allowed, now)

  // Refuse an unverifiable bearer on a missing or expired id so it matches a live team link (401).
  // Delegate to answerSealed first so a live anonymous share (no Firestore record) still serves its bytes.
  if (request.method === 'GET' && !record && request.headers.has('Authorization')) {
    const at = now()
    if ((await signInForTeam(request, env, at)) === 'refused') {
      const sealed = await answerSealed(request, env, name, record, isTeam, gone, allowed, () => at)
      return sealed.status === 404 ? reply(401, allowed, { error: 'word' }) : sealed
    }
  }

  if (request.method === 'PUT' && !request.headers.has(EDIT_HEADER) && request.headers.get('Content-Type')?.includes('application/json')) {
    return await putTeam(request, env, name, record, allowed, now())
  }

  return answerSealed(request, env, name, record, isTeam, gone, allowed, now)
}
