import { SHARE_DAYS, SHARE_MAX_BYTES } from '../../src/io/shareProtocol.ts'
import type { Env } from './service.ts'

/*
 * The plumbing every answer shares: the two answer shapes with their CORS, the bearer identity behind a request, the
 * body read up to a limit, the address a limit is counted against, and Cloudflare's person check.
 */

const CHECK = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'
export const DAY = 24 * 60 * 60 * 1000

/** The page that asked, if it is one that was named. Nothing when it is not, or when nothing asked from a page. */
export type Allowed = { origin: string } | null

export type Who = { uid: string; displayName?: string; hd?: string; personalGoogle?: boolean; personalGithub?: boolean; needsSession?: boolean; authTime?: number; signInProvider?: string; email?: string; emailVerified?: boolean; /** When the ID token runs out, in seconds since the epoch. */ tokenExp?: number }

export type Read = { ok: true; bytes: Uint8Array<ArrayBuffer> } | { ok: false; reason: 'size' | 'empty' }

export function allowedFrom(request: Request, env: Env): Allowed {
  const origin = request.headers.get('Origin')
  return origin && (env.ALLOWED_ORIGINS ?? '').split(',').some((named) => named.trim() === origin) ? { origin } : null
}

/** On everything the service gives, so nothing it gives is taken for a page. */
export const KEPT_FROM_SHOWING = { 'X-Content-Type-Options': 'nosniff' }

export const corsOf = (allowed: Allowed): Record<string, string> => ({ Vary: 'Origin', ...(allowed ? { 'Access-Control-Allow-Origin': allowed.origin } : {}) })

/** An answer in the two shapes the service gives: a few words as JSON, or nothing. */
export function reply(status: number, allowed: Allowed, body?: Record<string, unknown>, headers: Record<string, string> = {}): Response {
  return body === undefined
    ? new Response(null, { status, headers: { ...KEPT_FROM_SHOWING, ...corsOf(allowed), ...headers } })
    : new Response(JSON.stringify(body), { status, headers: { ...KEPT_FROM_SHOWING, ...corsOf(allowed), 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } })
}

/** Whether the caller used a sign-in this service accepts: Google, or a GitHub account it has confirmed with GitHub. */
export const isAcceptedSignIn = (who: Who): boolean =>
  who.signInProvider === 'google.com' || (who.signInProvider === 'github.com' && who.personalGithub === true)

/** Whether the service has confirmed this as a personal account, which can use links for named people only. */
export const isPersonalAccount = (who: Who): boolean => who.personalGoogle === true || who.personalGithub === true

/**
 * Who sent a Firebase ID token: their identity, nothing when no token was sent, or `'refused'` when a token was sent
 * that will not verify (including one from a revoked or deleted account). Any other provider is
 * refused, so turning one on in Firebase gives nobody access here.
 */
export async function signedIn(request: Request, env: Env): Promise<Who | 'refused' | null> {
  const header = request.headers.get('Authorization') ?? ''
  const token = /^Bearer\s+(.+)$/i.exec(header)?.[1]
  if (!token) return null
  if (!env.verifyFirebase) return 'refused'
  const who = await env.verifyFirebase(token)
  if (!who) return 'refused'
  if (!isAcceptedSignIn(who)) return 'refused'
  return who
}

/**
 * The bytes of a put, read a piece at a time and only up to what a share may hold. A sender may say nothing about how
 * much is coming, or say too little, so what is read is counted and the rest of the request is cut off: it is never
 * read into memory.
 */
export async function readToLimit(request: Pick<Request, 'body'>, max: number = SHARE_MAX_BYTES): Promise<Read> {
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

/** The address a request came from, as it is counted against the limit. A connection is given a whole stretch of the newer addresses, so one stretch counts as one address. */
export function counted(from: string): string {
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

/** How long Cloudflare's Turnstile check may take before the proof is refused. */
const CHECK_WITHIN_MS = 5000

/**
 * How many read requests one account may make a minute, under the key `read:<uid>`: the team head, the history and
 * one version, opening a link, the access answer (with the renewal answer of a stopped link), watching and the
 * watching list, the live status, and the `standing`, `assignments` and `tasks` projections. The write routes stop at
 * twenty. This is 1500, sized from what the editor asks: the heaviest portfolio scan, with tasks and reviews, makes
 * three requests per link, so two full scans of a directory of 200 links take 1200 and leave room to open links in the
 * same minute. A page asking its link's head once a minute spends a fifteen-hundredth of it; with live sessions on,
 * a page asks the live status every fifteen seconds, and the access answer beside it while no session runs.
 *
 * The count is kept in the memory of the service instance (`minuteWindow.ts`), not in Firestore: a count in Firestore
 * would be a write transaction on one document per account and minute, so two of the account's requests that overlap
 * would contend on it and one would be refused as over its budget, far below the ceiling, besides billing a write for
 * every read. In memory nothing contends and Firestore being down does not reach the count. The count is of one
 * instance alone, and the service is capped at five instances (`deploy-share.yml`), so an account is allowed at most
 * five times 1500 a minute over all of them. Nothing is kept past the minute counted in, and nothing but the key and
 * its count is kept at all.
 *
 * The count is of requests, not of billable reads: one request is one count whatever it goes on to read, and the
 * sign-in check and the link's own record are read before the count, so a request refused with 429 has already
 * cost both. A page that is refused here is told so after it is admitted, never in place of a 401, 403 or 404. (#1002)
 */
export const READ_LIMIT = 1500

/** Counts a read against the account's read budget. Returns whether it may go on; where nothing is bound, nothing is counted. */
export const withinReadBudget = async (env: Pick<Env, 'UPLOADS'>, uid: string): Promise<boolean> =>
  env.UPLOADS === undefined || (await env.UPLOADS.limit({ key: `read:${uid}`, max: READ_LIMIT })).success

/**
 * Asks Cloudflare's Turnstile whether the proof was made by a person in a browser. No proof, no answer, or an answer
 * that will not read, is no proof. With `hostname`, the proof must also name that host as the page that asked.
 */
export async function proves(proof: string | null, from: string, secret: string, hostname?: string, action?: string): Promise<boolean> {
  if (!proof) return false
  const asked = new FormData()
  asked.set('secret', secret)
  asked.set('response', proof)
  asked.set('remoteip', from)
  try {
    const response = await fetch(CHECK, { method: 'POST', body: asked, signal: AbortSignal.timeout(CHECK_WITHIN_MS) })
    const checked = (await response.json()) as { success?: unknown; hostname?: unknown; action?: unknown }
    const wanted = hostname?.trim().toLowerCase()
    return response.ok && checked.success === true && (!action || checked.action === action) && (!wanted || (typeof checked.hostname === 'string' && checked.hostname.toLowerCase() === wanted))
  } catch {
    return false
  }
}

/** How long a link works. A number of days that is not one is the usual year. */
export function daysIn(env: Env): number {
  return Math.max(1, Math.floor(Number(env.SHARE_DAYS) || SHARE_DAYS))
}

/**
 * The words to log for a failed backend call: its code and message when it has them, otherwise its string, or
 * `'unknown fault'` when it says nothing or cannot be read at all. Never the object, whose request config can hold
 * the account's token. The text is logged as it is; the helper does not read it for secrets.
 */
export function faultText(error: unknown): string {
  // A catch-all log must never make things worse, so an error that fights being read (a throwing getter or Proxy trap) gets words instead of a crash of its own.
  try {
    let text = ''
    if (typeof error === 'object' && error !== null) {
      const { code, message } = error as { code?: unknown; message?: unknown }
      const parts = [code, message].filter((part) => typeof part === 'string' || typeof part === 'number').map(String)
      // Only an error with no code or message is read as its string.
      if (parts.length > 0) text = parts.join(' ')
      else text = String(error)
    } else {
      text = String(error)
    }
    return text.trim() === '' ? 'unknown fault' : text
  } catch {
    return 'unknown fault'
  }
}
