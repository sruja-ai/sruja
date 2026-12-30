import { isRecord } from '../../src/model/guards.ts'

/**
 * Pure advisory comparison between confirmed design retry settings and repository configuration,
 * for one base revision and one head revision. The caller supplies every record: each revision
 * carries its own confirmed design counts, its own mappings from a stable connection ID to a
 * repository-relative JSON file and JSON Pointer, and its own already-read JSON data. This module
 * never reads files, the network or Git, so it can run on any two revisions a caller has in hand.
 *
 * Both sides must speak the same semantics: a design count and a mapped configuration value count
 * retries after the initial attempt (0 means the caller never retries). A mapping states its
 * semantics explicitly, and anything else is reported as unknown rather than compared.
 *
 * Every finding is advisory. Nothing here gates a change, edits a diagram or touches a saved
 * confirmation.
 */

/** The only semantics a mapping may declare, matching what a design retry count means. */
const REQUIRED_SEMANTICS = 'retries-after-initial'

/** One confirmed design retry setting. `retries` and `confirmed` arrive from parsed data and are checked, not trusted. */
export type RetryDriftDesign = {
  /** The stable connection ID the setting belongs to. */
  edge: string
  /** The confirmed count of retries after the initial attempt. */
  retries: unknown
  /** Must be exactly `true`; anything else leaves the intent unconfirmed. */
  confirmed: unknown
}

/** One opt-in mapping from a stable connection ID to a value in a repository-relative JSON file. */
export type RetryDriftMapping = {
  /** The stable connection ID the mapping belongs to. */
  edge: string
  /** Repository-relative JSON file path. Absolute paths and paths outside the repository are rejected. */
  path: string
  /** RFC 6901 JSON Pointer into the mapped file's parsed data. */
  pointer: string
  /** What the pointed value counts. Only `retries-after-initial` can be compared. */
  semantics: unknown
  /** Optional human-readable connection name, such as `Orders → Payments`. */
  label?: string
}

/** One revision's design, configuration mappings and JSON data. Missing files are simply absent from `files`. */
export type RetryDriftRevision = {
  design: readonly RetryDriftDesign[]
  mappings: readonly RetryDriftMapping[]
  /** Already-read parsed JSON, by repository-relative path. A path not present here is a missing file. */
  files: Readonly<Record<string, unknown>>
}

/** Why one revision's value for a connection could not be established. Reasons never carry values. */
export type RetryDriftUnknownReason =
  | 'unconfirmed-design'
  | 'invalid-design-count'
  | 'ambiguous-design'
  | 'unmapped'
  | 'ambiguous-mapping'
  | 'unsupported-semantics'
  | 'invalid-path'
  | 'invalid-pointer'
  | 'missing-file'
  | 'missing-pointer'
  | 'invalid-config-value'

/** How much of the comparison a connection's unknown covers. */
export type RetryDriftSide = 'base' | 'head' | 'both'

/** One connection whose drift could not be established, with no configuration or design values echoed. */
export type RetryDriftUnknown = {
  edge: string
  label: string
  side: RetryDriftSide
  reason: RetryDriftUnknownReason
  /** The mapped path, when the mapping itself was valid. */
  path?: string
  /** The mapped pointer, when the pointer itself was valid. */
  pointer?: string
}

/**
 * One compared connection that mismatched at the head (`new`, `existing`, `unknown-history`) or
 * mismatched only at the base (`resolved`). `expected` and `observed` are the head design and
 * configuration counts; the `base` fields carry the base side when it was known.
 */
export type RetryDriftFinding = {
  status: 'new' | 'existing' | 'unknown-history' | 'resolved'
  edge: string
  label: string
  expected: number
  observed: number
  path: string
  pointer: string
  baseExpected?: number
  baseObserved?: number
  /** The base mapping's location, when it differs from the head's. */
  basePath?: string
  basePointer?: string
}

/** The whole advisory result for one base and head revision. Plain data, ready for JSON output. */
export type RetryDriftResult = {
  /** Mismatches at the head: introduced here, already present, or present with unknown history. */
  drift: RetryDriftFinding[]
  /** Mismatches that only the base had; the head matches its design again. */
  resolved: RetryDriftFinding[]
  /** Mapped settings that match their design on both sides. */
  unchanged: number
  unknown: RetryDriftUnknown[]
  /** Mapped settings compared on both sides: drift plus resolved plus unchanged. */
  checked: number
  /** Mapped settings that remain unknown. */
  unknownCount: number
}

type Known = { known: true; design: number; observed: number; path: string; pointer: string }
type Side = Known | { known: false; reason: RetryDriftUnknownReason; path?: string; pointer?: string }

const MAX_POINTER_DEPTH = 32
const MAX_POINTER_LENGTH = 4096
const MAX_POINTER_TOKEN = 256

/** Tokens that would read inherited or dangerous properties instead of the document's own data. */
const FORBIDDEN_TOKENS = new Set(['__proto__', 'constructor', 'prototype'])

/** The repository-relative path guard the source advisory uses: no absolute paths, `..`, backslashes or control characters. */
function repositoryRelative(path: string): boolean {
  return !/[\\:\p{Cc}]/u.test(path) && !path.startsWith('~/') &&
    path.split('/').every(part => part && part !== '.' && part !== '..')
}

/** Splits an RFC 6901 pointer into unescaped tokens, or returns undefined when it is malformed or too deep. */
function pointerTokens(pointer: string): readonly string[] | undefined {
  if (pointer === '') return []
  if (!pointer.startsWith('/') || pointer.length > MAX_POINTER_LENGTH) return undefined
  const tokens: string[] = []
  for (const raw of pointer.slice(1).split('/')) {
    // A tilde must escape: ~1 for / and ~0 for ~. Anything else is not a pointer this reads.
    if (raw.length > MAX_POINTER_TOKEN || /~(?![01])/.test(raw)) return undefined
    tokens.push(raw.replaceAll('~1', '/').replaceAll('~0', '~'))
  }
  if (tokens.length > MAX_POINTER_DEPTH) return undefined
  return tokens
}

/** Reads a pointer's value from parsed JSON through own data properties only, bounded by the token list. */
function readPointer(document: unknown, tokens: readonly string[]): { found: true; value: unknown } | { found: false } {
  let at: unknown = document
  for (const token of tokens) {
    if (Array.isArray(at)) {
      // Array indices are written without leading zeros; anything else names nothing in an array.
      if (!/^(0|[1-9]\d*)$/.test(token) || !Object.hasOwn(at, token)) return { found: false }
      at = at[Number(token)]
    } else if (isRecord(at)) {
      if (FORBIDDEN_TOKENS.has(token) || !Object.hasOwn(at, token)) return { found: false }
      at = at[token]
    } else {
      return { found: false }
    }
  }
  return { found: true, value: at }
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && value >= 0 && Number.isSafeInteger(value)
}

function entriesBy<T extends { edge: string }>(items: readonly T[], edge: string): T[] {
  return items.filter(item => item.edge === edge)
}

/** Reads one revision's design and mapped configuration value for one connection. */
function readSide(revision: RetryDriftRevision, edge: string): Side {
  const design = entriesBy(revision.design, edge)
  if (design.length > 1) return { known: false, reason: 'ambiguous-design' }
  const expected = design[0]
  if (!expected || expected.confirmed !== true) return { known: false, reason: 'unconfirmed-design' }
  if (!isCount(expected.retries)) return { known: false, reason: 'invalid-design-count' }

  const mappings = entriesBy(revision.mappings, edge)
  if (mappings.length === 0) return { known: false, reason: 'unmapped' }
  if (mappings.length > 1) return { known: false, reason: 'ambiguous-mapping' }
  const { path, pointer } = mappings[0]!
  if (mappings[0]!.semantics !== REQUIRED_SEMANTICS) return { known: false, reason: 'unsupported-semantics' }
  // An invalid path or pointer is reported without being echoed back.
  if (!repositoryRelative(path)) return { known: false, reason: 'invalid-path' }
  const tokens = pointerTokens(pointer)
  if (tokens === undefined) return { known: false, reason: 'invalid-pointer' }
  if (!Object.hasOwn(revision.files, path) || revision.files[path] === undefined) return { known: false, reason: 'missing-file', path }
  const found = readPointer(revision.files[path], tokens)
  if (!found.found) return { known: false, reason: 'missing-pointer', path, pointer }
  if (!isCount(found.value)) return { known: false, reason: 'invalid-config-value', path, pointer }
  return { known: true, design: expected.retries, observed: found.value, path, pointer }
}

function labelOf(edge: string, base: RetryDriftRevision, head: RetryDriftRevision): string {
  for (const revision of [head, base]) {
    const label = revision.mappings.find(mapping => mapping.edge === edge)?.label
    if (label) return label
  }
  return edge
}

/**
 * Compares each revision's confirmed design with its own mapped configuration, joined by stable
 * connection ID. Only connections mapped in either revision are considered. A mismatch at the head
 * whose base could not be checked is reported with unknown history, and missing head evidence is
 * never read as a repair: an unknown stays unknown.
 */
export function retryDrift(base: RetryDriftRevision, head: RetryDriftRevision): RetryDriftResult {
  const edges = new Set([...base.mappings, ...head.mappings].map(mapping => mapping.edge))
  const drift: RetryDriftFinding[] = []
  const resolved: RetryDriftFinding[] = []
  const unknown: RetryDriftUnknown[] = []
  let unchanged = 0

  for (const edge of edges) {
    const before = readSide(base, edge)
    const after = readSide(head, edge)
    const label = labelOf(edge, base, head)
    // Missing head evidence is never read as a repair: the comparison stays unknown.
    if (!after.known) {
      unknown.push({
        edge,
        label,
        side: before.known ? 'head' : 'both',
        reason: after.reason,
        ...(after.path !== undefined && { path: after.path }),
        ...(after.pointer !== undefined && { pointer: after.pointer }),
      })
      continue
    }
    const finding: RetryDriftFinding = {
      status: 'new',
      edge,
      label,
      expected: after.design,
      observed: after.observed,
      path: after.path,
      pointer: after.pointer,
    }
    if (!before.known) {
      // The head can be read, but without base evidence a match is not known to be unchanged
      // and a mismatch is reported with unknown history.
      if (after.observed !== after.design) drift.push({ ...finding, status: 'unknown-history' })
      else unknown.push({
        edge,
        label,
        side: 'base',
        reason: before.reason,
        ...(before.path !== undefined && { path: before.path }),
        ...(before.pointer !== undefined && { pointer: before.pointer }),
      })
      continue
    }
    const drifts = after.observed !== after.design
    const drifted = before.observed !== before.design
    const history = {
      baseExpected: before.design,
      baseObserved: before.observed,
      ...(before.path !== after.path && { basePath: before.path }),
      ...(before.pointer !== after.pointer && { basePointer: before.pointer }),
    }
    if (drifts) drift.push({ ...finding, status: drifted ? 'existing' : 'new', ...history })
    else if (drifted) resolved.push({ ...finding, status: 'resolved', ...history })
    else unchanged++
  }

  return { drift, resolved, unknown, unchanged, checked: drift.length + resolved.length + unchanged, unknownCount: unknown.length }
}

function retryWord(count: number): string {
  return `${count} ${count === 1 ? 'retry' : 'retries'}`
}

/**
 * Renders untrusted text safely on one reviewer line: control characters, including ANSI escapes
 * and line endings, become visible escapes, so mapped labels, paths and pointers cannot forge
 * extra lines. The JSON output keeps the raw values; only these lines are escaped.
 */
function plain(text: string): string {
  return text.replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, (ch) => {
    if (ch === '\n') return '\\n'
    if (ch === '\r') return '\\r'
    if (ch === '\t') return '\\t'
    return `\\u${ch.codePointAt(0)!.toString(16).padStart(4, '0')}`
  })
}

function at(path: string, pointer: string): string {
  return `\`${plain(path)}\` at \`${plain(pointer)}\``
}

function place(path: string, pointer: string): string {
  return `in ${at(path, pointer)}`
}

/**
 * The sentence for a moved mapping: both mapped locations with the observation read at each, so
 * every status can carry the base evidence's own location. It compares observations only and
 * claims nothing about a file being edited at either location. Undefined when the mapping did not
 * move.
 */
function movedMapping(finding: RetryDriftFinding): string | undefined {
  if (finding.basePath === undefined && finding.basePointer === undefined) return undefined
  const from = at(finding.basePath ?? finding.path, finding.basePointer ?? finding.pointer)
  return `The mapping moved from ${from} (value ${finding.baseObserved ?? finding.observed}) to ${at(finding.path, finding.pointer)} (value ${finding.observed}).`
}

/** One drift or resolved finding as reviewer-facing text, following the wording the issue asks for. */
export function retryDriftLine(finding: RetryDriftFinding): string {
  const placeText = place(finding.path, finding.pointer)
  const label = plain(finding.label)
  const moved = movedMapping(finding)
  if (finding.status === 'new') {
    // A moved mapping is reported as the mapping's move, comparing the two observations only.
    if (moved) return `New drift · ${label} — The design specifies ${retryWord(finding.expected)}. ${moved}`
    // A 'new' finding is only produced when the base side was known, so its fields are present.
    // Unknown base fields fall back to the head values, leaving the comparison sentence unstated.
    const base = { expected: finding.baseExpected ?? finding.expected, observed: finding.baseObserved ?? finding.observed }
    const designChanged = base.expected !== finding.expected
    const configChanged = base.observed !== finding.observed
    let change: string
    if (designChanged && configChanged) {
      change = `The PR changes the design from ${retryWord(base.expected)} to ${retryWord(finding.expected)} and the configured value from ${base.observed} to ${finding.observed} ${placeText}.`
    } else if (designChanged) {
      change = `The PR changes the design from ${retryWord(base.expected)} to ${retryWord(finding.expected)}; the configured value stays ${finding.observed} ${placeText}.`
    } else if (configChanged) {
      change = `The PR changes the configured value from ${base.observed} to ${finding.observed} ${placeText}.`
    } else {
      change = `The configured value is ${finding.observed} ${placeText}.`
    }
    return `New drift · ${label} — The design specifies ${retryWord(finding.expected)}. ${change}`
  }
  if (finding.status === 'existing') {
    const text = `Existing drift · ${label} — The design specifies ${retryWord(finding.expected)}, but the configured value is ${finding.observed} ${placeText}; the base was also mismatched.`
    return moved ? `${text} ${moved}` : text
  }
  if (finding.status === 'unknown-history') {
    return `Drift with unknown history · ${label} — The design specifies ${retryWord(finding.expected)}, but the configured value is ${finding.observed} ${placeText}; the base revision could not be checked.`
  }
  const text = `Resolved drift · ${label} — The design specifies ${retryWord(finding.expected)} and the configured value is ${finding.observed} ${placeText}; the base was mismatched (${finding.baseObserved} configured against ${retryWord(finding.baseExpected ?? 0)}).`
  return moved ? `${text} ${moved}` : text
}

const SIDE_TEXT: Record<RetryDriftSide, string> = { base: 'the base revision', head: 'the head revision', both: 'either revision' }

/** One unknown as text. Reasons only, never configuration values. */
export function retryDriftUnknownLine(unknown: RetryDriftUnknown): string {
  return `Unchecked · ${plain(unknown.label)} — ${SIDE_TEXT[unknown.side]} could not be checked (${unknown.reason}); no conclusion is drawn about this connection.`
}

/** All findings, resolved mismatches, unknowns and the count summary as reviewer-facing lines. */
export function retryDriftLines(result: RetryDriftResult): string[] {
  return [
    ...result.drift.map(retryDriftLine),
    ...result.resolved.map(retryDriftLine),
    ...result.unknown.map(retryDriftUnknownLine),
    `Checked ${result.checked} mapped setting${result.checked === 1 ? '' : 's'}; ${result.unknownCount} remain${result.unknownCount === 1 ? 's' : ''} unknown.`,
  ]
}
