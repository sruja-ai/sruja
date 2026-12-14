import { EDIT_HEADER, PROOF_HEADER, SHARE_DAYS, SHARE_ID, SHARE_MAX_BYTES, SHARE_WORD, onThisMachine, shapedAsSeal } from '../../src/io/shareProtocol.ts'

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
  verifyFirebase?: (token: string) => Promise<{ uid: string; hd?: string; authTime?: number; signInProvider?: string } | null>
}

const CHECK = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'
const METHODS = 'GET, PUT, DELETE, OPTIONS'
const HEADERS = `Content-Type, Authorization, ${EDIT_HEADER}, ${PROOF_HEADER}`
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

  const name = /^\/s\/([^/]+)$/.exec(pathname)?.[1]
  if (!name) return reply(404, allowed, { error: 'unknown' })
  if (!SHARE_ID.test(name)) return reply(400, allowed, { error: 'name' })
  // A browser is written through only from a page that was named. A request from nowhere in particular is not one.
  if (request.method !== 'GET' && request.headers.has('Origin') && !allowed) return reply(403, null, { error: 'origin' })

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
    if (!kept) return reply(404, allowed, { error: 'none' })
    if (!mine && !(fingerprint && same(kept.customMetadata.edit ?? '', fingerprint))) return reply(403, allowed, { error: 'word' })
    await env.SHARES.delete(name)
    return reply(204, allowed)
  }
  if (request.method !== 'PUT') return reply(404, allowed, { error: 'unknown' })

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

  const read = await readToLimit(request)
  if (!read.ok) return reply(read.reason === 'size' ? 413 : 400, allowed, { error: read.reason })
  // So the service is a store of sealed diagrams, and of nothing else.
  const bytes = read.bytes
  if (!shapedAsSeal(bytes)) return reply(400, allowed, { error: 'shape' })

  const made = now()
  const expiresAt = new Date(made + daysIn(env) * DAY).toISOString()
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
      made: new Date(made).toISOString(),
      expires: expiresAt,
    },
    httpMetadata: { contentType: 'application/octet-stream' },
  })
  return reply(kept ? 200 : 201, allowed, { id: name, expiresAt })
}

export type Who = { uid: string; hd?: string; authTime?: number; signInProvider?: string }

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
  if (who.signInProvider && who.signInProvider !== 'google.com') return 'refused'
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
