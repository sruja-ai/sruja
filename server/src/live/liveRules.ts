import { SHARE_MAX_BYTES } from '../../../src/io/shareProtocol.ts'
import { LIVE_CERTAINTY, LIVE_EVIDENCE_FIELDS, LIVE_LIMITS, LIVE_PRIVATE_FIELDS, type LiveChange, type LiveClientMessage, type LiveFrame, type LiveRefusal } from '../../../src/io/liveSession.ts'

/*
 * The rules of what a socket may say. Nothing here reads or writes: it reads one message, bounds a frame, checks every
 * change against the shape the reader applies, and looks through a snapshot for what a shared copy leaves out. It does
 * not read the diagram: that is the app's.
 */

export type ParsedMessage = { ok: true; message: LiveClientMessage } | { ok: false; reason: 'shape' }

/** A frame as it is kept: the snapshot as the JSON text the owner sent, or the changes as they were. */
export type KeptFrame = { ok: true; n: number; snapshot?: string; changes?: LiveChange[] }
export type FrameCheck = KeptFrame | { ok: false; reason: LiveRefusal; n?: number; kept?: number }

const isFields = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
/** A non-empty text within `max` bytes as it travels: a character of several bytes counts for all of them. */
const isText = (value: unknown, max: number): value is string => typeof value === 'string' && value !== '' && utf8Bytes(value) <= max
/** A Firebase ID token is under two kilobytes; a link's time and a session's id are far shorter. */
const TOKEN_MAX = 4096
const WORD_MAX = 64
const NO: ParsedMessage = { ok: false, reason: 'shape' }
const encoder = new TextEncoder()

/** The size of a text as it travels, in bytes of UTF-8: a character of several bytes counts for all of them. */
export const utf8Bytes = (text: string): number => encoder.encode(text).length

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
      return { ok: true, message: { type: value.type, token, linkMadeAt, ...named, ...(value.type === 'join' && value.showName === true && { showName: true }) } }
    }
    case 'renew':
      return isText(token, TOKEN_MAX) ? { ok: true, message: { type: 'renew', token } } : NO
    case 'end':
      return { ok: true, message: { type: 'end' } }
    case 'request':
    case 'release':
    case 'take':
      return { ok: true, message: { type: value.type } }
    case 'grant':
    case 'decline':
      return isText(value.id, WORD_MAX) ? { ok: true, message: { type: value.type, id: value.id } } : NO
    case 'frame': {
      const { n, snapshot, changes, g } = value
      if (typeof n !== 'number' || !Number.isFinite(n) || (snapshot === undefined) === (changes === undefined)) return NO
      if (changes !== undefined && !Array.isArray(changes)) return NO
      if (g !== undefined && (typeof g !== 'number' || !Number.isInteger(g) || g < 0 || g >= 2 ** 31)) return NO
      return { ok: true, message: { type: 'frame', n, ...(g === undefined ? {} : { g }), ...(snapshot !== undefined ? { snapshot } : { changes: changes as LiveChange[] }) } }
    }
    default:
      return NO
  }
}

/**
 * Whether a frame may be kept, against the session it is for and what the writer has sent this second. The order is
 * the cheapest refusal first, and a frame refused here is never kept, so its number stays free to be sent again.
 * Sizes are in bytes of UTF-8, as the text travels.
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
    if (json === undefined || utf8Bytes(json) > SHARE_MAX_BYTES) return { ok: false, reason: 'size', n }
    return screened(frame.snapshot, n) ?? { ok: true, n, snapshot: json }
  }
  const changes = frame.changes!
  if (changes.length > LIVE_LIMITS.changes) return { ok: false, reason: 'size', n }
  const json = asJson(changes)
  if (json === undefined || utf8Bytes(json) > LIVE_LIMITS.changesBytes) return { ok: false, reason: 'size', n }
  for (const one of changes) {
    const refused = checkChange(one)
    if (refused) return { ok: false, reason: refused, n }
  }
  return { ok: true, n, changes }
}

/** The refusal for a snapshot a shared copy could not carry, or undefined where it could. */
const screened = (value: unknown, n: number): Extract<FrameCheck, { ok: false }> | undefined => {
  const verdict = screenFrame(value)
  return verdict === 'ok' ? undefined : { ok: false, reason: verdict, n }
}

const isId = (value: unknown): value is string => isText(value, LIVE_LIMITS.idChars)
const isWords = (value: unknown): value is string => typeof value === 'string' && value.length <= LIVE_LIMITS.wordsChars
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const isProps = isFields
/** Whether an object has only the keys allowed, and all the ones it must have. */
const shaped = (value: unknown, allowed: readonly string[], required: readonly string[]): value is Record<string, unknown> =>
  isFields(value) && Object.keys(value).every((key) => allowed.includes(key)) && required.every((key) => key in value)
const optional = (value: Record<string, unknown>, key: string, check: (one: unknown) => boolean): boolean => !(key in value) || check(value[key])

/** Where a block sits: four finite numbers and nothing else. */
const isLayout = (value: unknown): boolean => {
  if (!shaped(value, ['x', 'y', 'w', 'h'], ['x', 'y', 'w', 'h'])) return false
  const { x, y, w, h } = value
  return isNumber(x) && isNumber(y) && isNumber(w) && isNumber(h)
}

const NODE_KEYS = ['id', 'type', 'name', 'props', 'parent', 'layer', 'notes', 'locked'] as const
const EDGE_KEYS = ['id', 'from', 'to', 'props', 'label'] as const
const EDGE_PATCH_KEYS = ['id', 'props', 'label'] as const

/** A block, whole or as a patch of one: a patch names at least one field to change. */
function isNode(value: unknown, patch: boolean): boolean {
  if (!shaped(value, NODE_KEYS, patch ? ['id'] : ['id', 'type', 'name'])) return false
  return (
    isId(value.id) && optional(value, 'type', isWords) && optional(value, 'name', isWords) && optional(value, 'props', isProps) &&
    optional(value, 'parent', isId) && optional(value, 'layer', isWords) && optional(value, 'notes', isWords) && optional(value, 'locked', (one) => typeof one === 'boolean') &&
    (patch ? Object.keys(value).length > 1 : true)
  )
}

/** A connection, whole or as a patch of one. */
function isEdge(value: unknown, patch: boolean): boolean {
  if (!shaped(value, patch ? EDGE_PATCH_KEYS : EDGE_KEYS, patch ? ['id'] : ['id', 'from', 'to'])) return false
  return (
    isId(value.id) && (patch || (isId(value.from) && isId(value.to))) && optional(value, 'props', isProps) && optional(value, 'label', isWords) &&
    (patch ? Object.keys(value).length > 1 : true)
  )
}

const isIdList = (value: unknown): value is string[] => Array.isArray(value) && value.length > 0 && value.length <= LIVE_LIMITS.changes && value.every(isId)

/**
 * Whether a change is one the reader can apply, exactly as `LiveChange` has it: `'shape'` where it is not, `'private'`
 * where it carries what a shared copy leaves out, undefined where it may travel.
 */
export function checkChange(change: LiveChange): Extract<LiveRefusal, 'shape' | 'private'> | undefined {
  if (!isFields(change)) return 'shape'
  switch (change.op) {
    case 'add':
      if (!shaped(change, ['op', 'node'], ['op', 'node']) || !isNode(change.node, false)) return 'shape'
      break
    case 'connect':
      if (!shaped(change, ['op', 'edge'], ['op', 'edge']) || !isEdge(change.edge, false)) return 'shape'
      break
    case 'move': {
      if (!shaped(change, ['op', 'layout'], ['op', 'layout']) || !isFields(change.layout)) return 'shape'
      const places = Object.values(change.layout)
      if (places.length === 0 || places.length > LIVE_LIMITS.changes || !places.every(isLayout)) return 'shape'
      break
    }
    case 'edit': {
      if (!shaped(change, ['op', 'node', 'edge'], ['op'])) return 'shape'
      const node = 'node' in change, edge = 'edge' in change
      if (node === edge) return 'shape'
      if (node ? !isNode(change.node, true) : !isEdge(change.edge, true)) return 'shape'
      break
    }
    case 'delete': {
      if (!shaped(change, ['op', 'nodes', 'edges'], ['op'])) return 'shape'
      const nodes = 'nodes' in change ? change.nodes : undefined
      const edges = 'edges' in change ? change.edges : undefined
      if (nodes === undefined && edges === undefined) return 'shape'
      if (nodes !== undefined && !isIdList(nodes)) return 'shape'
      if (edges !== undefined && !isIdList(edges)) return 'shape'
      break
    }
    default:
      return 'shape'
  }
  // The shape leaves no room for a field of its own; a prop could still be named after one.
  const verdict = screenFrame(change)
  return verdict === 'ok' ? undefined : verdict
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

/** An evidence entry is by property key, and each one keeps only the fields a shared copy does, its certainty one of the states the reader knows. */
function screenEvidence(evidence: unknown): boolean {
  if (!isFields(evidence)) return false
  return Object.values(evidence).every((entry) => {
    if (!isFields(entry) || !Object.keys(entry).every((key) => LIVE_EVIDENCE_FIELDS.includes(key))) return false
    // A certainty names a state the reader knows, so nothing else can travel under its name.
    return !('certainty' in entry) || (typeof entry.certainty === 'string' && LIVE_CERTAINTY.includes(entry.certainty))
  })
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
