import { SHARE_MAX_BYTES } from '../../../src/io/shareProtocol.ts'
import { LIVE_EVIDENCE_FIELDS, LIVE_LIMITS, LIVE_PRIVATE_FIELDS, type LiveClientMessage, type LiveFrame, type LiveRefusal } from '../../../src/io/liveSession.ts'

/*
 * The rules of what a socket may say. Nothing here reads or writes: it reads one message, bounds a frame and looks
 * through it for what a shared copy leaves out. It does not read the diagram: that is the app's.
 */

export type ParsedMessage = { ok: true; message: LiveClientMessage } | { ok: false; reason: 'shape' }

/** A frame as it is kept: the snapshot as the JSON text the owner sent, or the changes as they were. */
export type KeptFrame = { ok: true; n: number; snapshot?: string; changes?: unknown[] }
export type FrameCheck = KeptFrame | { ok: false; reason: LiveRefusal; n?: number; kept?: number }

const isFields = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value: unknown, max: number): value is string => typeof value === 'string' && value !== '' && value.length <= max
/** A Firebase ID token is under two kilobytes; a link's time and a session's id are far shorter. */
const TOKEN_MAX = 4096
const WORD_MAX = 64
const NO: ParsedMessage = { ok: false, reason: 'shape' }

/** Reads one message. Only the fields the service uses are kept; any other shape is `'shape'`. */
export function parseMessage(text: string): ParsedMessage {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return NO
  }
  if (!isFields(value)) return NO
  const { token, linkMadeAt, session } = value
  switch (value.type) {
    case 'start':
    case 'join': {
      if (!isText(token, TOKEN_MAX) || !isText(linkMadeAt, WORD_MAX)) return NO
      if (value.type === 'join' && session !== undefined && !isText(session, WORD_MAX)) return NO
      const named = value.type === 'join' && isText(session, WORD_MAX) ? { session } : {}
      return { ok: true, message: { type: value.type, token, linkMadeAt, ...named } }
    }
    case 'renew':
      return isText(token, TOKEN_MAX) ? { ok: true, message: { type: 'renew', token } } : NO
    case 'end':
      return { ok: true, message: { type: 'end' } }
    case 'frame': {
      const { n, snapshot, changes } = value
      if (typeof n !== 'number' || !Number.isFinite(n) || (snapshot === undefined) === (changes === undefined)) return NO
      if (changes !== undefined && !Array.isArray(changes)) return NO
      return { ok: true, message: { type: 'frame', n, ...(snapshot !== undefined ? { snapshot } : { changes: changes as unknown[] }) } }
    }
    default:
      return NO
  }
}

/**
 * Whether a frame may be kept, against the session it is for and what the writer has sent this second. The order is
 * the cheapest refusal first, and a frame refused here is never kept, so its number stays free to be sent again.
 */
export function checkFrame(frame: LiveFrame, session: { n: number; baseN: number }, rate: FrameRate, now: number): FrameCheck {
  const n = frame.n
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n >= 2 ** 31) return { ok: false, reason: 'shape', n }
  if (!rate.take(now).ok) return { ok: false, reason: 'fast', n }
  // The writer numbers the frames, one at a time: one sent again is stale, and one that skips a number would leave a
  // reader with a diagram that never was.
  if (n <= session.n) return { ok: false, reason: 'stale', n, kept: session.n }
  if (n > session.n + 1) return { ok: false, reason: 'gap', n, kept: session.n }
  if (frame.changes !== undefined && session.baseN === 0) return { ok: false, reason: 'base', n }
  if (frame.snapshot !== undefined) {
    const json = asJson(frame.snapshot)
    if (json === undefined || json.length > SHARE_MAX_BYTES) return { ok: false, reason: 'size', n }
    return screened(frame.snapshot, n) ?? { ok: true, n, snapshot: json }
  }
  const changes = frame.changes!
  if (changes.some((one) => !isFields(one))) return { ok: false, reason: 'shape', n }
  if (changes.length > LIVE_LIMITS.changes) return { ok: false, reason: 'size', n }
  const json = asJson(changes)
  if (json === undefined || json.length > LIVE_LIMITS.changesBytes) return { ok: false, reason: 'size', n }
  for (const one of changes) {
    const refused = screened(one, n)
    if (refused) return refused
  }
  return { ok: true, n, changes }
}

/** The refusal for a value a shared copy could not carry, or undefined where it could. */
const screened = (value: unknown, n: number): Extract<FrameCheck, { ok: false }> | undefined => {
  const verdict = screenFrame(value)
  return verdict === 'ok' ? undefined : { ok: false, reason: verdict, n }
}

/** What a frame is to the screen: fit to keep, holding what a shared copy leaves out, or not a JSON object. */
export type Screening = 'ok' | 'private' | 'shape'
type Unfit = Exclude<Screening, 'ok'>

/**
 * `'private'` where a frame holds what a shared copy leaves out (`LIVE_PRIVATE_FIELDS`, or an evidence entry with more
 * than its origin and tool), `'shape'` where it is not a JSON object or nests too deep to look through, else `'ok'`.
 * The service does not read the diagram.
 */
export function screenFrame(value: unknown): Screening {
  return isFields(value) ? (screenFields(value, LIVE_LIMITS.depth) ?? 'ok') : 'shape'
}

function screenFields(fields: Record<string, unknown>, depth: number): Unfit | undefined {
  if (depth <= 0) return 'shape'
  for (const [key, one] of Object.entries(fields)) {
    if (LIVE_PRIVATE_FIELDS.includes(key)) return 'private'
    if (key === 'evidence' && !screenEvidence(one)) return 'private'
    const unfit = screenValue(one, depth - 1)
    if (unfit) return unfit
  }
  return undefined
}

function screenValue(value: unknown, depth: number): Unfit | undefined {
  if (value === null) return undefined
  if (Array.isArray(value)) {
    for (const one of value) {
      const unfit = screenValue(one, depth)
      if (unfit) return unfit
    }
    return undefined
  }
  if (isFields(value)) return screenFields(value, depth)
  // Undefined is not JSON: it came from nowhere a socket can have sent.
  return value === undefined ? 'shape' : undefined
}

/** An evidence entry is by property key, and each one keeps only the two fields a shared copy does. */
function screenEvidence(evidence: unknown): boolean {
  if (!isFields(evidence)) return false
  return Object.values(evidence).every((entry) => isFields(entry) && Object.keys(entry).every((key) => LIVE_EVIDENCE_FIELDS.includes(key)))
}

/** The JSON text of a parsed value, or undefined where it cannot be written. Nothing read from a socket has such a value. */
function asJson(value: unknown): string | undefined {
  try {
    return JSON.stringify(value)
  } catch {
    return undefined
  }
}

/** A bucket of frames: a burst is taken at once, and one more per second refills it, up to the burst. */
export class FrameRate {
  private readonly perSecond: number
  private readonly burst: number
  private tokens: number
  private last: number | undefined

  constructor(perSecond: number, burst: number) {
    this.perSecond = perSecond
    this.burst = burst
    this.tokens = burst
  }

  /** Takes one frame at `now`, or says how long until there is one. */
  take(now: number): { ok: true } | { ok: false; retryMs: number } {
    if (this.last !== undefined) this.tokens = Math.min(this.burst, this.tokens + ((now - this.last) / 1000) * this.perSecond)
    this.last = now
    if (this.tokens >= 1) {
      this.tokens -= 1
      return { ok: true }
    }
    return { ok: false, retryMs: Math.max(1, Math.ceil(((1 - this.tokens) / this.perSecond) * 1000)) }
  }
}
