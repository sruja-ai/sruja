import { EDIT_HEADER, PROOF_HEADER, SHARE_DAYS, SHARE_ID, SHARE_MAX_BYTES, SHARE_WORD, VERSION_HEADER, onThisMachine, shapedAsSeal } from '../../src/io/shareProtocol.ts'
import type { Landing, ShareRecord, ShareStore } from './records.ts'

/*
 * The share service: one process in front of one bucket, and nothing else. It keeps sealed bytes under a name the
 * app chose, gives them to anyone who asks for that name, and lets them be replaced or taken away only on the word
 * the app made for them. It has no users and no list of what it holds, and it cannot read any of it.
 */

/** The part of a bucket that the service uses. */
export type ObjectStore = {
  put(key: string, value: ArrayBuffer, options?: { customMetadata?: Record<string, string>; httpMetadata?: { contentType?: string } }): Promise<unknown>
  head(key: string): Promise<{ customMetadata: Record<string, string> } | null>
  get(key: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer>; customMetadata: Record<string, string> } | null>
  delete(key: string): Promise<unknown>
}

export type Env = {
  SHARES: ObjectStore
  /** Counts the shares made from one address, where one is bound. */
  UPLOADS?: { limit(options: { key: string }): Promise<{ success: boolean }> }
  /** The pages that may use this service from a browser, one origin each, separated by commas. */
  ALLOWED_ORIGINS?: string
  SHARE_DAYS?: string
  /**
   * The two halves of the check that a person asked. With both, every put is checked. With neither, a put is kept only
   * where every page that may write is on this machine. With one, nothing is kept.
   */
  TURNSTILE_SITE_KEY?: string
  TURNSTILE_SECRET_KEY?: string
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
  verifyFirebase?: (token: string) => Promise<{ uid: string; hd?: string; authTime?: number; signInProvider?: string; email?: string } | null>
  /** Owned and team links. Without it, only anonymous sealed shares are kept. */
  RECORDS?: ShareStore
  /** Tells a team link's chat channels: one post per webhook url. Wired in `main.ts` with `fetch`; tests stand in. */
  NOTIFY?: { post(url: string, text: string): Promise<boolean> }
  /** Where the app lives, for the link a channel notice points at. */
  APP_ORIGIN?: string
}

const CHECK = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'
const METHODS = 'GET, PUT, POST, DELETE, OPTIONS'
const HEADERS = `Content-Type, Authorization, ${EDIT_HEADER}, ${PROOF_HEADER}, ${VERSION_HEADER}`
const DAY = 24 * 60 * 60 * 1000

/** The page that asked, if it is one that was named. Nothing when it is not, or when nothing asked from a page. */
type Allowed = { origin: string } | null

export async function answer(request: Request, env: Env, now: () => number = Date.now): Promise<Response> {
  const allowed = allowedFrom(request, env)

  if (request.method === 'OPTIONS') {
    return allowed
      ? reply(204, allowed, undefined, { 'Access-Control-Allow-Methods': METHODS, 'Access-Control-Allow-Headers': HEADERS, 'Access-Control-Max-Age': '86400' })
      : reply(204, null)
  }

  const { pathname } = new URL(request.url)
  if (pathname === '/config') {
    return request.method === 'GET'
      ? reply(200, allowed, { turnstile: checked(env) ? env.TURNSTILE_SITE_KEY : null, maxBytes: SHARE_MAX_BYTES, days: daysIn(env) })
      : reply(404, allowed, { error: 'unknown' })
  }

  const route = /^\/s\/([^/]+)(\/(head|versions|watch|hooks)|\/versions\/(\d+)|\/hooks\/(\d+))?$/.exec(pathname)
  const name = route?.[1]
  const sub = route?.[3]
  const old = route?.[4] ? Number(route[4]) : null
  const hookN = route?.[5] ? Number(route[5]) : null
  if (!name) return reply(404, allowed, { error: 'unknown' })
  if (!SHARE_ID.test(name)) return reply(400, allowed, { error: 'name' })
  // A browser is written through only from a page that was named. A request from nowhere in particular is not one.
  if (request.method !== 'GET' && request.headers.has('Origin') && !allowed) return reply(403, null, { error: 'origin' })

  // The team's small answers do not tell someone without a sign-in which ids are real. A watch, a channel or a
  // numbered version asked with no Authorization at all is answered as a name nothing was kept under, before any
  // look in Firestore — a write without a token would otherwise cost 401 on a live team link against 404 on an id
  // that is not there. The bare gets of head and the version list are answered that way further down, each with
  // their own look (or none).
  if ((sub === 'watch' || sub === 'hooks' || old !== null || hookN !== null) && !request.headers.has('Authorization')) {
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

  // The head of a team link: the version, its time and its note, and not the diagram. Like every sub-path below it
  // answers only for a team link, and a bare get — no token — gets the answer a name nothing was kept under gets,
  // so the path gives nothing away to someone with no sign-in at all.
  if (request.method === 'GET' && sub === 'head') {
    const access = await admitTeammate(request, env, record, gone, now(), allowed)
    if (access instanceof Response) return access
    return reply(200, allowed, {
      version: access.record.version ?? 1,
      publishedAt: access.record.publishedAt?.toISOString() ?? '',
      note: access.record.note ?? '',
      ...(access.record.landing !== undefined ? { landing: access.record.landing } : {}),
    })
  }

  // The whole history of a team link: when each version was published, by whom, and what it said — never a diagram body.
  if (request.method === 'GET' && sub === 'versions') {
    const access = await admitTeammate(request, env, record, gone, now(), allowed)
    if (access instanceof Response) return access
    const history = await env.RECORDS!.versions(name)
    return reply(200, allowed, {
      versions: history.map((version) => ({
        n: version.n,
        publishedAt: version.publishedAt.toISOString(),
        publishedBy: version.publishedBy,
        note: version.note,
        summary: version.summary,
        ...(version.landing !== undefined ? { landing: version.landing } : {}),
      })),
    })
  }

  // One version as it was published. A number that was never kept is a version that is not there, like the link itself.
  if (request.method === 'GET' && old !== null) {
    const access = await admitTeammate(request, env, record, gone, now(), allowed)
    if (access instanceof Response) return access
    const published = (await env.RECORDS!.versions(name)).find((version) => version.n === old)
    // A number that was never kept is a version that is not there, like the link itself.
    if (!published) return reply(404, allowed, { error: 'none' })
    let diagram: unknown = null
    try {
      diagram = JSON.parse(published.diagramJson)
    } catch {
      return reply(503, allowed, { error: 'unknown' })
    }
    return reply(200, allowed, {
      diagram,
      version: published.n,
      note: published.note,
      publishedAt: published.publishedAt.toISOString(),
      publishedBy: published.publishedBy,
      summary: published.summary,
      ...(published.landing !== undefined ? { landing: published.landing } : {}),
    })
  }

  // Watching and stopping a team link: any teammate of the link's Workspace may, not only the owner. The same three
  // answers the read routes above give: a link that is not there or has run its time, a sign-in that is not one,
  // and a Workspace that is not the link's.
  if (sub === 'watch' && (request.method === 'PUT' || request.method === 'DELETE')) {
    const access = await admitTeammate(request, env, record, gone, now(), allowed)
    if (access instanceof Response) return access
    const { who } = access
    if (request.method === 'PUT') {
      // A watcher starts out having seen the version there is now, and their doc carries the expiry the link has
      // at this moment, so it goes when the link goes; watching again picks up the link's newer life.
      await env.RECORDS!.watch(name, { uid: who.uid, email: who.email ?? '', since: new Date(now()), lastSeenVersion: access.record.version ?? 1, expiresAt: access.record.expiresAt })
      return reply(200, allowed, { watching: true })
    }
    await env.RECORDS!.unwatch(name, who.uid)
    return reply(204, allowed)
  }

  // The chat channels a link is told on: the owner's alone — a teammate may watch, but may not wire the link to a
  // webhook. The same three answers the team routes above give, and then ownership, with the word the owner paths
  // use. Every answer names a channel by its number, its host and its last four characters; the url never leaves.
  if (sub === 'hooks' || hookN !== null) {
    const access = await admitTeammate(request, env, record, gone, now(), allowed)
    if (access instanceof Response) return access
    const { record: link, who } = access
    // A teammate may watch, but may not wire the link to a webhook or take one away: the channels are the owner's.
    if (who.uid !== link.ownerUid) return reply(403, allowed, { error: 'word' })
    const records = env.RECORDS!

    if (sub === 'hooks' && request.method === 'PUT') {
      // A webhook url is a line or two; anything longer is not one.
      const body = await readToLimit(request, 2048)
      if (!body.ok) return reply(400, allowed, { error: 'word' })
      let url = ''
      try {
        url = String((JSON.parse(new TextDecoder().decode(body.bytes)) as { url?: unknown }).url ?? '')
      } catch {
        return reply(400, allowed, { error: 'word' })
      }
      // The host is checked before anything is kept or asked of it: a channel is one that was named, or it is not.
      if (!hookHostOk(url)) return reply(400, allowed, { error: 'word' })
      const told = await records.hooks(name)
      if (told.length >= HOOK_LIMIT) return reply(400, allowed, { error: 'hooks' })
      const n = told.reduce((top, one) => Math.max(top, one.n), 0) + 1
      // The channel doc carries the expiry the link has at this moment, so a stopped link leaves no channel behind
      // for the TTL policy to trip over later.
      await records.putHook(name, { n, url, failures: 0, disabled: false, createdAt: new Date(now()), expiresAt: link.expiresAt })
      return reply(201, allowed, { n, host: hostOf(url), last4: url.slice(-4) })
    }

    if (sub === 'hooks' && request.method === 'GET') {
      const kept = await records.hooks(name)
      return reply(200, allowed, {
        hooks: kept.map((one) => ({ n: one.n, host: hostOf(one.url), last4: one.url.slice(-4), failures: one.failures, disabled: one.disabled })),
      })
    }

    if (hookN !== null && request.method === 'DELETE') {
      const kept = (await records.hooks(name)).find((one) => one.n === hookN)
      // A number that was never kept is a channel that is not there, like the link itself.
      if (!kept) return reply(404, allowed, { error: 'none' })
      await records.deleteHook(name, hookN)
      return reply(204, allowed)
    }

    if (hookN !== null && request.method === 'POST') {
      const kept = (await records.hooks(name)).find((one) => one.n === hookN)
      if (!kept) return reply(404, allowed, { error: 'none' })
      const told = env.NOTIFY
        ? await env.NOTIFY.post(kept.url, `Test from Sruja. Updates to ${link.title} will be told here.`).catch(() => false)
        : false
      return told ? reply(200, allowed, { sent: true }) : reply(502, allowed, { error: 'hook' })
    }
  }

  // Any method this file does not answer on the paths above — and any sub-path it does not know — is a path that is
  // not there.
  if (sub !== undefined || old !== null || hookN !== null) return reply(404, allowed, { error: 'unknown' })

  if (request.method === 'GET' && isTeam && record) {
    // A team link is not sealed: the server can read it. Still only the maker's Workspace, with a fresh sign-in.
    const access = await admitTeammate(request, env, record, gone, now(), allowed)
    if (access instanceof Response) return access
    let diagram: unknown = null
    try {
      diagram = JSON.parse(access.record.diagramJson ?? 'null')
    } catch {
      return reply(503, allowed, { error: 'unknown' })
    }
    // Opening the link counts the newest version as seen. The store says nothing for someone who does not watch it.
    await env.RECORDS!.setLastSeen(name, access.who.uid, access.record.version ?? 1)
    return reply(200, allowed, {
      diagram,
      expiresAt: access.record.expiresAt.toISOString(),
      mode: 'team',
      title: access.record.title,
      version: access.record.version ?? 1,
      publishedAt: access.record.publishedAt?.toISOString(),
      note: access.record.note,
      summary: access.record.summary,
    })
  }

  if (request.method === 'PUT' && !request.headers.has(EDIT_HEADER) && request.headers.get('Content-Type')?.includes('application/json')) {
    return await putTeam(request, env, name, record, allowed, now())
  }

  if (request.method === 'GET') {
    const object = await env.SHARES.get(name)
    // One whose time ran out is taken away as it is asked for.
    if (!object || Date.parse(object.customMetadata.expires ?? '') < now()) {
      if (object) await env.SHARES.delete(name)
      return reply(404, allowed, { error: 'none' })
    }
    return new Response(await object.arrayBuffer(), {
      // Bytes to save: a browser is told to show them as nothing else.
      headers: { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment', 'Cache-Control': 'no-store', ...KEPT_FROM_SHOWING, ...corsOf(allowed) },
    })
  }

  // From here a share is replaced or taken away. The word is the usual key; a signed-in owner may use their Firebase
  // identity instead, for links they own. Size is checked before a token is verified, so a too-big post never costs a
  // call to Firebase.
  if (Number(request.headers.get('Content-Length')) > SHARE_MAX_BYTES) return reply(413, allowed, { error: 'size' })

  const word = request.headers.get(EDIT_HEADER)
  const fingerprint = word && SHARE_WORD.test(word) ? await digest(word) : null
  const auth = await signedIn(request, env)
  if (auth === 'refused') return reply(401, allowed, { error: 'word' })
  const signed = auth
  if (!signed && !fingerprint) return reply(400, allowed, { error: 'word' })

  // The word is asked first. It costs one look in the bucket, where the check costs a question put to another service.
  const kept = await env.SHARES.head(name)
  const owner = kept?.customMetadata.owner
  const mine = signed && owner === signed.uid
  // A share that already has an owner cannot be taken over by someone else who happens to have the word and is signed in.
  if (owner && signed && !mine && !(fingerprint && same(kept?.customMetadata.edit ?? '', fingerprint))) {
    return reply(403, allowed, { error: 'word' })
  }
  if (kept && !mine && !(fingerprint && same(kept.customMetadata.edit ?? '', fingerprint))) return reply(403, allowed, { error: 'word' })

  if (request.method === 'DELETE') {
    if (isTeam && record) {
      const access = await admitOwner(request, env, record, gone, now(), allowed)
      if (access instanceof Response) return access
      // Stopping takes the version history with the link.
      await env.RECORDS!.deleteTeam(name)
      return reply(204, allowed)
    }
    if (!kept) return reply(404, allowed, { error: 'none' })
    if (!mine && !(fingerprint && same(kept.customMetadata.edit ?? '', fingerprint))) return reply(403, allowed, { error: 'word' })
    await env.SHARES.delete(name)
    return reply(204, allowed)
  }
  if (request.method !== 'PUT') return reply(404, allowed, { error: 'unknown' })
  // A team link lives in Firestore, not in the bucket. An anonymous put must not replace it. An owned anonymous
  // link may also have a `mode: 'link'` record for My links; that one is still sealed and replaceable by the word.
  if (isTeam) return reply(403, allowed, { error: 'word' })

  const from = env.clientAddress(request)
  // One account and one address are both counted on a put, so a signed-in user cannot walk around the per-address limit.
  const countedAs = signed ? [`uid:${signed.uid}`, counted(from)] : [counted(from)]
  if (env.UPLOADS) {
    for (const key of countedAs) {
      if (!(await env.UPLOADS.limit({ key })).success) return reply(429, allowed, { error: 'often' })
    }
  }

  const site = env.TURNSTILE_SITE_KEY ?? ''
  const secret = env.TURNSTILE_SECRET_KEY ?? ''
  // A signed-in owner is already shown to be a person; Turnstile is for anonymous uploads.
  if (!signed) {
    if (site === '' || secret === '') {
      if (site !== secret) return reply(503, allowed, { error: 'setup' })
      // With no check a script can keep what it likes. That is no matter on this machine, where the service is tried, and nowhere else.
      if (!forThisMachine(env)) return reply(503, allowed, { error: 'setup' })
    } else if (!(await proves(request.headers.get(PROOF_HEADER), from, secret))) {
      return reply(403, allowed, { error: 'proof' })
    }
  }

  const payload = await readToLimit(request)
  if (!payload.ok) return reply(payload.reason === 'size' ? 413 : 400, allowed, { error: payload.reason })
  // So the service is a store of sealed diagrams, and of nothing else.
  const bytes = payload.bytes
  if (!shapedAsSeal(bytes)) return reply(400, allowed, { error: 'shape' })

  const madeAt = now()
  const expiresAt = new Date(madeAt + daysIn(env) * DAY).toISOString()
  // A replace keeps what this request does not send, so the owner and the word survive a plain word-only update.
  const nextEdit = fingerprint ?? kept?.customMetadata.edit ?? ''
  const nextOwner = owner ?? (signed ? signed.uid : undefined)
  if (signed && owner && !mine && nextOwner !== owner) {
    return reply(403, allowed, { error: 'word' })
  }
  await env.SHARES.put(name, bytes.buffer, {
    customMetadata: {
      edit: nextEdit,
      ...(nextOwner ? { owner: nextOwner } : {}),
      made: new Date(madeAt).toISOString(),
      expires: expiresAt,
    },
    httpMetadata: { contentType: 'application/octet-stream' },
  })
  return reply(kept ? 200 : 201, allowed, { id: name, expiresAt })
}

export type Who = { uid: string; hd?: string; authTime?: number; signInProvider?: string; email?: string }

/**
 * Who sent a Firebase ID token: their identity, nothing when no token was sent, or `'refused'` when a token was sent
 * that will not verify (including one from a revoked or deleted account). The owner path only takes Google sign-in;
 * other providers would let anyone with a token skip Turnstile if they were ever turned on.
 */
async function signedIn(request: Request, env: Env): Promise<Who | 'refused' | null> {
  const header = request.headers.get('Authorization') ?? ''
  const token = /^Bearer\s+(.+)$/i.exec(header)?.[1]
  if (!token) return null
  if (!env.verifyFirebase) return 'refused'
  const who = await env.verifyFirebase(token)
  if (!who) return 'refused'
  if (who.signInProvider !== 'google.com') return 'refused'
  return who
}

/**
 * Team actions need a sign-in newer than seven days. A refresh token keeps minting ID tokens with the old `hd` for as
 * long as the session lasts, and Google never tells us the Workspace account was suspended. Task 4 calls this on every
 * team create, open, update and stop; anonymous links do not need it.
 */
export function signInIsFresh(who: Who, now: number): boolean {
  return typeof who.authTime === 'number' && now - who.authTime * 1000 <= 7 * 24 * 60 * 60 * 1000
}

/** How many chat channels one team link may be told on. */
const HOOK_LIMIT = 3

/** The chat hosts a webhook may name, and the host suffixes a channel behind a tenant may sit under. */
export const HOOK_HOSTS = ['chat.googleapis.com', 'hooks.slack.com']
export const HOOK_SUFFIXES = ['.webhook.office.com', '.logic.azure.com']

/** Whether a webhook url is one the service will ever post to: it must parse as https, and its host must be named or sit under a named suffix. */
export function hookHostOk(url: string): boolean {
  try {
    const asked = new URL(url)
    // A channel is spoken to over https alone: an allowed host over plain http would send the webhook's secret
    // path, and whatever the publish says beside it, in the clear.
    if (asked.protocol !== 'https:') return false
    const host = asked.hostname
    return HOOK_HOSTS.some((one) => host === one) || HOOK_SUFFIXES.some((one) => host.endsWith(one))
  } catch {
    return false
  }
}

/** The host of a webhook url, the whole of what any answer says of one beside the last four characters. */
function hostOf(url: string): string {
  try {
    return new URL(url).hostname
  } catch {
    return ''
  }
}

/** The URL a watcher notice links to: the team link, plus `&d=` and `&b=` when a landing names where it changed. */
export function noticeLink(origin: string, name: string, landing?: Landing): string {
  const base = `${origin}/#s=${encodeURIComponent(name)}`
  if (!landing) return base
  return `${base}&d=${encodeURIComponent(landing.diagram)}${landing.block !== undefined ? `&b=${encodeURIComponent(landing.block)}` : ''}`
}

const LANDING_ID = /^[A-Za-z0-9_-]{1,100}$/

/** Keeps only landings whose ids match plain diagram/block ids; anything else is dropped rather than failing publish. */
function landingOf(raw: unknown): Landing | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const { diagram, block } = raw as { diagram?: unknown; block?: unknown }
  if (typeof diagram !== 'string' || !LANDING_ID.test(diagram)) return undefined
  if (block === undefined) return { diagram }
  if (typeof block !== 'string' || !LANDING_ID.test(block)) return undefined
  return { diagram, block }
}

/**
 * What a channel is told of one publish: the headline with who made it, the note, what changed — the summary's first
 * twenty lines, then a count of the rest — and the link to open the version at, last.
 */
export function hookMessage(input: { title: string; version: number; by: string; note: string; summary: string; link: string }): string {
  const lines = [`${input.title} — v${input.version} by ${input.by}`]
  if (input.note !== '') lines.push(input.note)
  const said = input.summary === '' ? [] : input.summary.split('\n')
  lines.push(...said.slice(0, 20))
  if (said.length > 20) lines.push(`and ${said.length - 20} more changes`)
  lines.push(`Open where it changed: ${input.link}`)
  return lines.join('\n')
}

function allowedFrom(request: Request, env: Env): Allowed {
  const origin = request.headers.get('Origin')
  return origin && (env.ALLOWED_ORIGINS ?? '').split(',').some((named) => named.trim() === origin) ? { origin } : null
}

/** Whether the service is run for this machine alone, as it is to be tried: at least one page may write to it, and every one is on it. */
function forThisMachine(env: Env): boolean {
  const pages = (env.ALLOWED_ORIGINS ?? '').split(',').filter((named) => named.trim() !== '')
  return pages.length > 0 && pages.every(onThisMachine)
}

/** The address a request came from, as it is counted against the limit. A connection is given a whole stretch of the newer addresses, so one stretch counts as one address. */
function counted(from: string): string {
  const address = from.toLowerCase()
  if (!address.includes(':')) return address
  // Written out in eight groups, for an address that leaves some out between two colons.
  const [head = '', tail = ''] = address.split('::')
  const left = head === '' ? [] : head.split(':')
  const right = tail === '' ? [] : tail.split(':')
  const missing = Math.max(0, 8 - left.length - right.length)
  const groups = [...left, ...Array<string>(missing).fill('0'), ...right]
  return groups.slice(0, 4).join(':')
}

export type Read = { ok: true; bytes: Uint8Array<ArrayBuffer> } | { ok: false; reason: 'size' | 'empty' }

/**
 * The bytes of a put, read a piece at a time and only up to what a share may hold. A sender may say nothing about how
 * much is coming, or say too little, so what is read is counted and the rest of the request is cut off: it is never
 * read into memory.
 */
export async function readToLimit(request: Request, max: number = SHARE_MAX_BYTES): Promise<Read> {
  const reader = request.body?.getReader()
  if (!reader) return { ok: false, reason: 'empty' }
  const pieces: Uint8Array[] = []
  let length = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    length += value.byteLength
    if (length > max) {
      await reader.cancel()
      return { ok: false, reason: 'size' }
    }
    pieces.push(value)
  }
  if (length === 0) return { ok: false, reason: 'empty' }
  const bytes = new Uint8Array(length)
  let at = 0
  for (const piece of pieces) {
    bytes.set(piece, at)
    at += piece.byteLength
  }
  return { ok: true, bytes }
}

function checked(env: Env): boolean {
  return (env.TURNSTILE_SITE_KEY ?? '') !== '' && (env.TURNSTILE_SECRET_KEY ?? '') !== ''
}

/** How long a link works. A number of days that is not one is the usual year. */
function daysIn(env: Env): number {
  return Math.max(1, Math.floor(Number(env.SHARE_DAYS) || SHARE_DAYS))
}

/** On everything the service gives, so nothing it gives is taken for a page. */
const KEPT_FROM_SHOWING = { 'X-Content-Type-Options': 'nosniff' }

const corsOf = (allowed: Allowed): Record<string, string> => ({ Vary: 'Origin', ...(allowed ? { 'Access-Control-Allow-Origin': allowed.origin } : {}) })

/** An answer in the two shapes the service gives: a few words as JSON, or nothing. */
function reply(status: number, allowed: Allowed, body?: Record<string, unknown>, headers: Record<string, string> = {}): Response {
  return body === undefined
    ? new Response(null, { status, headers: { ...KEPT_FROM_SHOWING, ...corsOf(allowed), ...headers } })
    : new Response(JSON.stringify(body), { status, headers: { ...KEPT_FROM_SHOWING, ...corsOf(allowed), 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } })
}


/** A team link's record, when the store is wired and the id is a team share. */
type TeamWho = { uid: string; hd?: string; authTime?: number; signInProvider?: string; email?: string }

/**
 * Who may use a team link right now. Requires a Google Firebase sign-in, a Workspace `hd`, and a sign-in newer than
 * seven days — a refresh token keeps minting tokens with the old `hd` long after someone left the company.
 */
async function signInForTeam(request: Request, env: Env, at: number): Promise<TeamWho | 'refused' | null> {
  const auth = await signedIn(request, env)
  if (auth === 'refused') return 'refused'
  if (auth === null) return null
  // A personal account has no Workspace domain: the caller says 403 `team`, not 401.
  if (!auth.hd) return auth
  if (!signInIsFresh(auth, at)) return 'refused'
  return auth
}

/** Team create and update: the body is JSON the server can read. No word; ownership is the Firebase user. */
async function putTeam(
  request: Request,
  env: Env,
  name: string,
  existing: ShareRecord | null,
  allowed: Allowed,
  at: number,
): Promise<Response> {
  if (!env.RECORDS) return reply(503, allowed, { error: 'setup' })
  const who = await signInForTeam(request, env, at)
  if (who === 'refused' || who === null) return reply(401, allowed, { error: 'word' })
  // Personal Gmail has no Workspace domain and cannot make a team link.
  if (!who.hd) return reply(403, allowed, { error: 'team' })
  if (existing && existing.mode === 'team' && existing.ownerUid !== who.uid) return reply(403, allowed, { error: 'word' })
  if (existing && existing.mode !== 'team') return reply(400, allowed, { error: 'word' })
  // Two people publishing at once must not silently lose one publish: the browser says what it last saw, and an
  // update that says nothing is refused the same way. A first make has nothing to lose. This check is the cheap
  // refusal; the transaction in the store re-reads the link and is the authority.
  if (existing?.mode === 'team' && request.headers.get(VERSION_HEADER) !== String(existing.version ?? 1)) {
    return reply(409, allowed, { error: 'version' })
  }
  // An anonymous share lives only in the bucket. Its id must not be taken over as a team link, or everyone holding
  // the old sealed link would be locked out of it.
  const sealed = await env.SHARES.head(name)
  if (sealed) return reply(403, allowed, { error: 'word' })

  const from = env.clientAddress(request)
  const countedAs = [`uid:${who.uid}`, counted(from)]
  if (env.UPLOADS) {
    for (const key of countedAs) {
      if (!(await env.UPLOADS.limit({ key })).success) return reply(429, allowed, { error: 'often' })
    }
  }

  const payload = await readToLimit(request)
  if (!payload.ok) return reply(payload.reason === 'size' ? 413 : 400, allowed, { error: payload.reason })
  if (payload.bytes.byteLength > SHARE_MAX_BYTES) return reply(413, allowed, { error: 'size' })

  let body: { title?: string; days?: number; diagram?: unknown; note?: string; summary?: string; landing?: unknown } = {}
  try {
    body = JSON.parse(new TextDecoder().decode(payload.bytes)) as typeof body
  } catch {
    return reply(400, allowed, { error: 'word' })
  }
  const diagramJson = JSON.stringify(body.diagram ?? null)
  if (diagramJson.length > SHARE_MAX_BYTES) return reply(413, allowed, { error: 'size' })

  const wanted = body.days === 30 || body.days === 90 || body.days === 365 ? body.days : null
  const days = wanted ?? existing?.days ?? 90
  const madeAt = at
  const expiresAt = new Date(madeAt + days * DAY)
  // Every successful put is a publish: the link keeps the newest version's number, and the history keeps its body.
  // The version this publish stands on is what the link carries now — a link made before versions were kept counts
  // as its first — and nothing at all for a first make.
  const previousN = existing ? existing.version ?? 1 : null
  const version = previousN === null ? 1 : previousN + 1
  // A note is one line; a summary is at most twenty lines of about a hundred characters. The summary is kept as it
  // was sent: its size is already bounded by the link's own body cap, which the size check above refuses past, so
  // cutting it here would only lose changes the watchers were told about.
  const note = String(body.note ?? '').slice(0, 140)
  const summary = String(body.summary ?? '')
  // A first make keeps no landing; updates keep a validated landing when one is sent.
  const landing = existing ? landingOf(body.landing) : undefined
  const publishedAt = new Date(madeAt)
  // A title left empty by an update — a reopened sheet can send none of its own — keeps the one the link already
  // carries, rather than wiping it; a first make has nothing to keep and takes what was sent.
  const sent = String(body.title ?? '').slice(0, 200)
  const title = existing && sent === '' ? existing.title : sent
  // A link made before this change has its drawing on the record and no history under it: the history is given that
  // drawing as a version-1 baseline first, so the first numbered update is a change from something the watchers can
  // open and a watcher who saw the link as version 1 sees the update as new.
  if (existing && existing.version === undefined) {
    await env.RECORDS.appendVersion(name, { n: 1, diagramJson: existing.diagramJson ?? 'null', note: '', summary: '', publishedAt: existing.updatedAt, publishedBy: '', expiresAt })
  }
  // The link doc, its version doc and the one prune land in one transaction, which re-reads the link inside itself:
  // two publishes standing on the same version cannot both go through, and the one that finds the version moved is
  // answered 409, the same as the cheap If-Match check above says.
  const published = await env.RECORDS.publishVersion(
    name,
    {
      ownerUid: who.uid,
      mode: 'team',
      title,
      teamDomain: who.hd,
      days,
      diagramJson,
      version,
      note,
      summary,
      ...(landing !== undefined ? { landing } : {}),
      publishedAt,
      createdAt: existing?.createdAt ?? new Date(madeAt),
      updatedAt: new Date(madeAt),
      expiresAt,
      publishedBy: who.email ?? '',
    },
    previousN,
    20,
  )
  if (published === 'stale') return reply(409, allowed, { error: 'version' })
  // The maker watches their own link from the first publish, and every publish of their own counts as seen at once.
  // After they stop watching, the last-seen write says nothing, so a publish does not put them back.
  if (!existing) {
    // The owner's watcher doc carries the same expiry the publish just set, like every doc under the link.
    await env.RECORDS.watch(name, { uid: who.uid, email: who.email ?? '', since: publishedAt, lastSeenVersion: version, expiresAt })
  }
  await env.RECORDS.setLastSeen(name, who.uid, version)
  const answer = reply(existing ? 200 : 201, allowed, { id: name, expiresAt: expiresAt.toISOString(), mode: 'team', version })
  // The channels are told of a real update only, after the reply is built and in a promise nothing waits for: a slow
  // or dead webhook never holds the save. A first make tells nobody — a channel is wired to a link that is there.
  if (existing) void notifyHooks(env, name, { title, version, by: who.email ?? '', note, summary, landing })
  return answer
}

/**
 * Tells one link's chat channels that a new version is there. Each post is awaited here, in the promise the caller
 * let go, so the posts race nothing and hold nothing. A channel that misses three publishes in a row is switched off
 * until the owner looks at it; one that answers is counted as hearing from the start again. Never rejects: the caller
 * let this promise go, and one that nobody holds must not take the instance down.
 */
async function notifyHooks(env: Env, name: string, notice: { title: string; version: number; by: string; note: string; summary: string; landing?: Landing }): Promise<void> {
  try {
    const records = env.RECORDS
    if (!records || !env.NOTIFY) return
    const link = noticeLink(env.APP_ORIGIN ?? 'https://sruja.ai', name, notice.landing)
    for (const hook of await records.hooks(name)) {
      if (hook.disabled) continue
      const ok = await env.NOTIFY.post(hook.url, hookMessage({ ...notice, link })).catch(() => false)
      const failures = ok ? 0 : hook.failures + 1
      // The counting is written back only where the channel is still there: one removed while the post was on its
      // way must not be brought back, url and all. Gone stays gone, and the next link reads no channel.
      await records.adjustIfKept({ name, sub: 'hooks', doc: String(hook.n) }, (data) => ({ ...data, failures, disabled: failures >= 3 }))
    }
  } catch {
    // The publish itself is already answered and safe; a fault here loses only the telling of it.
  }
}

/** One row of the Watching list: what a watcher needs, and never a diagram body. */
export type WatchingRow = { id: string; title: string; latestVersion: number; lastSeenVersion: number; note?: string; summary: string; publishedAt: string; landing?: Landing }

/**
 * The list behind `GET /me/watching`: every live team link this person watches, the newest publish first. A watcher
 * doc can outlive its link for a while — a link that is gone, one that is not a team link, and one whose time ran
 * out are all left out.
 */
export async function watchingList(records: ShareStore, uid: string, at: number): Promise<WatchingRow[]> {
  const rows: WatchingRow[] = []
  for (const watch of await records.watchingFor(uid)) {
    const record = await records.get(watch.id)
    if (!record || record.mode !== 'team' || record.expiresAt.getTime() <= at) continue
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


/** Who a team route admits, with the record it was admitted to, or the answer to give instead. */
type TeamAccess = { record: ShareRecord; who: TeamWho } | Response

/**
 * The answers every team route gives before its own work: a link that is not there or has run its time, a sign-in
 * that is not one, and a Workspace that is not the link's. TTL can take a day to run, so an expired team link is
 * refused here as well.
 */
async function admitTeammate(request: Request, env: Env, record: ShareRecord | null, expired: boolean, at: number, allowed: Allowed): Promise<TeamAccess> {
  if (!record || record.mode !== 'team') return reply(404, allowed, { error: 'none' })
  if (expired) return reply(404, allowed, { error: 'none' })
  const who = await signInForTeam(request, env, at)
  if (who === 'refused' || who === null) return reply(401, allowed, { error: 'word' })
  if (who.hd !== record.teamDomain) return reply(403, allowed, { error: 'team' })
  return { record, who }
}

/** The answers the owner's routes give: the link there and in time, the sign-in fresh, and the person the owner. */
async function admitOwner(request: Request, env: Env, record: ShareRecord | null, expired: boolean, at: number, allowed: Allowed): Promise<TeamAccess> {
  if (!record) return reply(404, allowed, { error: 'none' })
  if (expired) return reply(404, allowed, { error: 'none' })
  const who = await signInForTeam(request, env, at)
  if (who === 'refused' || who === null) return reply(401, allowed, { error: 'word' })
  if (who.uid !== record.ownerUid) return reply(403, allowed, { error: 'word' })
  return { record, who }
}

/** The word as it is kept: its digest, which cannot be read back into the word. */
async function digest(word: string): Promise<string> {
  const sum = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(word)))
  return [...sum].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** Whether two lines of text are the same, in the same time whatever in them is the same. */
function same(one: string, another: string): boolean {
  let different = one.length ^ another.length
  for (let at = 0; at < Math.max(one.length, another.length); at++) different |= one.charCodeAt(at) ^ another.charCodeAt(at)
  return different === 0
}

/**
 * Asks Cloudflare's Turnstile whether the proof was made by a person in a browser. No proof, no answer, or an answer
 * that will not read, is no proof.
 */
async function proves(proof: string | null, from: string, secret: string): Promise<boolean> {
  if (!proof) return false
  const asked = new FormData()
  asked.set('secret', secret)
  asked.set('response', proof)
  asked.set('remoteip', from)
  try {
    const response = await fetch(CHECK, { method: 'POST', body: asked })
    return ((await response.json()) as { success?: unknown }).success === true
  } catch {
    return false
  }
}
