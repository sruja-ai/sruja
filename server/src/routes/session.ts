import { SHARE_MAX_BYTES } from '../../../src/io/shareProtocol.ts'
import { counted as countedAddress, daysIn, isAcceptedSignIn, readToLimit, reply, withinReadBudget, type Allowed, type Who } from '../http.ts'
import type { Landing, ShareStore } from '../records.ts'
import { mayOpen, signInIsFresh } from './reader.ts'
import { belongsTo } from '../shareDocs.ts'
import { joinGithub, startSession, type SessionDeps } from '../session.ts'
import type { Env } from '../service.ts'

/*
 * The config answer and the `/me` routes: what a browser may do, what this Firebase user made and watches, and the
 * session post. `main.ts` serves them beside the share paths, so this file stays plain TypeScript, like service.ts.
 */

function checked(env: Env): boolean {
  return (env.TURNSTILE_SITE_KEY ?? '') !== '' && (env.TURNSTILE_SECRET_KEY ?? '') !== ''
}

export function answerConfig(request: Request, env: Env, allowed: Allowed): Response {
  return request.method === 'GET'
    ? reply(200, allowed, {
        turnstile: checked(env) ? env.TURNSTILE_SITE_KEY : null,
        maxBytes: SHARE_MAX_BYTES,
        days: daysIn(env),
        personalTeams: true,
        ...(env.RESTRICTED ? { restrictedLinks: true } : {}),
        ...(env.GITHUB_SIGN_IN ? { githubSignIn: true } : {}),
        // The page offers live sessions only where the service has them, and asking for control only where the service lets it.
        ...(env.LIVE_SESSIONS && env.LIVE ? { liveSessions: true } : {}),
        ...(env.LIVE_SESSIONS && env.LIVE && env.LIVE_CONTROL ? { liveControl: true } : {}),
      })
    : reply(404, allowed, { error: 'unknown' })
}

/** One row of the Watching list: what a watcher needs, and never a diagram body. */
export type WatchingRow = { id: string; title: string; latestVersion: number; lastSeenVersion: number; note?: string; summary: string; publishedAt: string; landing?: Landing }

/**
 * The list behind `GET /me/watching`: every live team link this person watches, the newest publish first. A watcher
 * doc can outlive its link for a while — a link that is gone or was made again under its id, one that is not a team link, and one whose time ran
 * out are all left out.
 */
export async function watchingList(records: ShareStore, who: Who, at: number): Promise<WatchingRow[]> {
  const rows: WatchingRow[] = []
  for (const watch of await records.watchingFor(who.uid)) {
    const record = await records.get(watch.id)
    if (!record || !belongsTo(record, watch.linkMadeAt, watch.watcher.since) || !(await mayOpen(records, record, who, at))) continue
    rows.push({
      id: watch.id,
      title: record.title,
      latestVersion: record.version ?? 1,
      lastSeenVersion: watch.watcher.lastSeenVersion,
      ...(record.note ? { note: record.note } : {}),
      summary: record.summary ?? '',
      publishedAt: record.publishedAt?.toISOString() ?? '',
      ...(record.landing !== undefined ? { landing: record.landing } : {}),
    })
  }
  // ISO times read in order as text, so the newest publish comes first.
  return rows.sort((a, b) => (a.publishedAt > b.publishedAt ? -1 : a.publishedAt < b.publishedAt ? 1 : 0))
}

/** What a `/me` route writes through: the parts of the Node answer these routes use. */
type MeRes = { statusCode: number; setHeader(name: string, value: string): unknown; end(body?: string): unknown }

/** What the `/me` routes need of the service's world, without the address the share paths count against. */
type MeEnv = Omit<Env, 'clientAddress'>

/**
 * The one answer the three `/me` routes share: the JSON reply with the headers every answer carries, the OPTIONS
 * preflight a browser asks first, and the bearer read and verified. The caller checks `session` before `bearer`.
 */
function meAnswers(request: Request, res: MeRes, env: MeEnv, session: SessionDeps | null, methods: string) {
  // A browser names one origin. The header can repeat, and the first name is the one that asked.
  const origin = request.headers.get('origin')
  const one = origin?.split(',')[0]
  const allowedNow = ((env.ALLOWED_ORIGINS ?? '').split(',').some((named) => named.trim() === one) && one) || ''
  const cors = { Vary: 'Origin', ...(allowedNow ? { 'Access-Control-Allow-Origin': allowedNow } : {}) }
  const reply = (status: number, body: Record<string, unknown>) => {
    res.statusCode = status
    for (const [name, value] of Object.entries({ 'X-Content-Type-Options': 'nosniff', ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })) {
      res.setHeader(name, value)
    }
    res.end(JSON.stringify(body))
  }
  const preflight = () => {
    res.statusCode = 204
    for (const [name, value] of Object.entries({
      'X-Content-Type-Options': 'nosniff',
      ...cors,
      'Access-Control-Allow-Methods': methods,
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
    })) {
      res.setHeader(name, value)
    }
    res.end()
  }
  const bearer = async (): Promise<Who | null> => {
    const token = (request.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
    if (!session) return null
    // signedIn in http.ts applies the same rule on the provider. An old or unconfirmed sign-in opens no team link, so it is
    // refused here too: a list with the team links left out would read as if there were none.
    const who = token ? await session.verifyFirebase(token) : null
    return who && isAcceptedSignIn(who) && !who.needsSession && signInIsFresh(who, Date.now()) ? who : null
  }
  return { reply, preflight, bearer }
}

// My links: what this Firebase user made. List fields only; never a diagram body.
export async function meShares(request: Request, res: MeRes, env: MeEnv, session: SessionDeps | null): Promise<void> {
  const { reply, preflight, bearer } = meAnswers(request, res, env, session, 'GET, OPTIONS')
  // A browser asks this before it may send Authorization.
  if (request.method === 'OPTIONS') return preflight()
  if (request.method !== 'GET' || !session) {
    reply(404, { error: 'unknown' })
    return
  }
  const who = await bearer()
  if (!who) {
    reply(401, { error: 'word' })
    return
  }
  const live = []
  const at = Date.now()
  if (env.RECORDS) {
    for (const one of await env.RECORDS.listFor(who.uid)) {
      if (one.ownerUid !== who.uid || one.expiresAt.getTime() <= at) continue
      if (one.mode === 'link' || await mayOpen(env.RECORDS, one, who, at)) live.push(one)
    }
  }
  reply(200, {
    shares: live.map((one) => ({
      id: one.id,
      title: one.title,
      mode: one.mode,
      expiresAt: one.expiresAt.toISOString(),
      updatedAt: one.updatedAt.toISOString(),
    })),
  })
}

// Watching: the team links this Firebase user watches, the newest publish first. List fields only; never a
// diagram body.
export async function meWatching(request: Request, res: MeRes, env: MeEnv, session: SessionDeps | null): Promise<void> {
  const { reply, preflight, bearer } = meAnswers(request, res, env, session, 'GET, OPTIONS')
  // A browser asks this before it may send Authorization.
  if (request.method === 'OPTIONS') return preflight()
  if (request.method !== 'GET' || !session) {
    reply(404, { error: 'unknown' })
    return
  }
  const who = await bearer()
  if (!who) {
    reply(401, { error: 'word' })
    return
  }
  // The list reads a document for every link watched, so it is counted before any of them is read.
  if (!(await withinReadBudget(env, who.uid))) {
    reply(429, { error: 'often' })
    return
  }
  // The expired and the gone are left out in the list itself, which sorts newest publish first.
  const watching = env.RECORDS ? await watchingList(env.RECORDS, who, Date.now()) : []
  reply(200, { watching })
}

const textOf = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined)

// A browser asks what it may do before it sends the session post.
export async function meSession(request: Request, res: MeRes, env: MeEnv, session: SessionDeps | null, from = ''): Promise<void> {
  const { reply, preflight } = meAnswers(request, res, env, session, 'POST, OPTIONS')
  if (request.method === 'OPTIONS') return preflight()
  if (request.method !== 'POST' || !session) {
    reply(404, { error: 'unknown' })
    return
  }
  // Two tokens fit in a kilobyte. Refuse on Content-Length first, then read in pieces and stop past 16 kB so a
  // large post is never fully pulled into memory (Cloud Run allows 32 MB).
  const said = Number(request.headers.get('Content-Length'))
  if (said > 16 * 1024) {
    reply(413, { error: 'size' })
    return
  }
  const read = await readToLimit(request, 16 * 1024)
  if (!read.ok) {
    reply(read.reason === 'size' ? 413 : 400, { error: read.reason === 'size' ? 'size' : 'word' })
    return
  }
  let body: { googleIdToken?: unknown; githubAccessToken?: unknown } | null = null
  try {
    body = JSON.parse(new TextDecoder().decode(read.bytes)) as { googleIdToken?: unknown; githubAccessToken?: unknown } | null
  } catch {
    reply(400, { error: 'word' })
    return
  }
  const bearer = (request.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '') || null
  const githubAccessToken = textOf(body?.githubAccessToken)
  // Firebase signed nobody in, because the address belongs to a Google user. Nobody has proved who they are yet, so the
  // tries are counted by address before GitHub is asked.
  if (!bearer && githubAccessToken) {
    if (env.UPLOADS && !(await env.UPLOADS.limit({ key: `github-join:${countedAddress(from)}` })).success) return reply(429, { error: 'often' })
    const joined = await joinGithub(githubAccessToken, session)
    return joined.ok ? reply(200, { joined: true }) : reply(joined.error === 'email' ? 403 : 401, { error: joined.error })
  }
  const back = await startSession({ bearer, googleIdToken: textOf(body?.googleIdToken), githubAccessToken }, session)
  if (!back.ok) {
    // A token that does not verify is 401; the word is the same one the share routes use.
    reply(back.error === 'email' ? 403 : 401, { error: back.error })
    return
  }
  reply(200, back.value)
}
