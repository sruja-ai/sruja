import { isCalendarDate } from '../rules/policyControl.ts'
import { safeHref } from './about.ts'
import { isRecord, isText } from './guards.ts'
import { parseIsoDate } from './isoDate.ts'

/*
 * Evidence and decisions about the checks of a diagram's policies. The diagram keeps the list exactly as it was written, so a
 * record that does not read is never lost, and there is one copy: everything else reads it through `readPolicyRecords`.
 * Records are design review guidance. None of them changes a question, an exit code or an invariant.
 */

/** What a record was about when it was written, one checksum for each part, so a later change can be named. See `recordFingerprint`. */
export type RecordFingerprint = { check: string; type: string; properties: string; connections: string }

type RecordBase = {
  id: string
  /** The id of the policy, and the id its check has in that policy. Two policies may use one check id. */
  policy: string
  check: string
  /** The one block or connection it is about. */
  target: string
  about: RecordFingerprint
  /** When it was written: a calendar date, or an ISO time with its zone. */
  at: string
}

/** An agent, and the revision of the diagram file it read. Evidence from one is a proposal until a person gives evidence of their own. */
export type AgentAuthor = { agent: string; revision: string }

export type EvidenceSays = 'supports' | 'contradicts' | 'does not apply'

export type CheckEvidence = RecordBase & {
  kind: 'evidence'
  by: string | AgentAuthor
  says: EvidenceSays
  /** The last calendar date it is good for. */
  goodUntil?: string
} & ({ restricted?: false; words: string; link?: string } | { restricted: true; /** Whom or where to ask. The content is never kept. */ ask: string })

/** A decision of a reviewer. `by` is text only, so an agent cannot be its author. */
export type CheckDecision = RecordBase & { kind: 'decision'; by: string; reason: string } & (
  | { decision: 'accepted' | 'change needed' }
  | { decision: 'exception'; /** The last calendar date it holds. */ until: string }
)

export type CheckRecord = CheckEvidence | CheckDecision

/**
 * What a record that does not read is about, where that can be told. It is told so that a check never goes back to an
 * earlier decision when a later one may be among them. `at` is there when it is a time that reads.
 */
export type UnreadRecord = Pick<RecordBase, 'policy' | 'check' | 'target'> & { at?: string; /** Whether it may be a decision. */ mayDecide: boolean }

/** The records that read, in the order of the file, and those that do not, with a warning for each. A warning never repeats what a record says. */
export type PolicyRecordReading = { records: readonly CheckRecord[]; unread: readonly UnreadRecord[]; warnings: readonly string[] }

/** The most characters of one text, the same as a comment may have. */
const TEXT_LIMIT = 500
/** The most characters of a link. */
export const RECORD_LINK_LIMIT = 2000
const SAYS: readonly unknown[] = ['supports', 'contradicts', 'does not apply'] satisfies EvidenceSays[]
const DECISIONS: readonly unknown[] = ['accepted', 'change needed', 'exception'] satisfies CheckDecision['decision'][]
const FINGERPRINT_PARTS = ['check', 'type', 'properties', 'connections'] as const satisfies (keyof RecordFingerprint)[]
const CHECKSUM = /^[0-9a-f]{8}-\d+$/
/** A time without a zone is another moment on each computer, so the latest decision could differ. */
const DATE_OR_ZONED_TIME = /^[^T]*$|(?:Z|[+-]\d\d:?\d\d)$/
const RESTRICTED_FIELDS = new Set(['id', 'policy', 'check', 'target', 'about', 'at', 'kind', 'by', 'says', 'goodUntil', 'restricted', 'ask'])

const TEXT = `must be text of 1 to ${TEXT_LIMIT} characters`
const DATE = 'must be a calendar date written YYYY-MM-DD'
const NOT_USED = 'so it is kept in the file and not used'

const isWords = (value: unknown): value is string => isText(value) && value.trim() !== '' && value.length <= TEXT_LIMIT
const isMoment = (value: unknown): boolean => isText(value) && DATE_OR_ZONED_TIME.test(value) && parseIsoDate(value) !== null
const isAgent = (value: unknown): boolean => isRecord(value) && isWords(value.agent) && isWords(value.revision)
const isFingerprint = (value: unknown): boolean => isRecord(value) && FINGERPRINT_PARTS.every((part) => isText(value[part]) && CHECKSUM.test(value[part]))

/** Whether a value is an HTTP or HTTPS address without a name or password in it, which would be content that opens something. */
function isLink(value: unknown): boolean {
  if (!isText(value) || value.length > RECORD_LINK_LIMIT || safeHref(value) === null || !URL.canParse(value)) return false
  const { username, password } = new URL(value)
  return username === '' && password === ''
}

/** Returns where a record is not right and why, or null when it reads. */
export function policyRecordProblem(record: unknown): string | null {
  if (!isRecord(record)) return ': must be an object'
  for (const field of ['id', 'policy', 'check', 'target'] as const) if (!isWords(record[field])) return `.${field}: ${TEXT}`
  if (!isMoment(record.at)) return '.at: must be a calendar date, or an ISO time with its zone'
  if (!isFingerprint(record.about)) return '.about: must have a checksum of the check, type, properties and connections'
  if (record.kind === 'evidence') return evidenceProblem(record)
  if (record.kind === 'decision') return decisionProblem(record)
  return '.kind: must be "evidence" or "decision"'
}

function evidenceProblem(record: Record<string, unknown>): string | null {
  if (!isWords(record.by) && !isAgent(record.by)) return '.by: must name a person, or an agent and the revision it read'
  if (!SAYS.includes(record.says)) return '.says: must be "supports", "contradicts" or "does not apply"'
  if (record.goodUntil !== undefined && !isCalendarDate(record.goodUntil)) return `.goodUntil: ${DATE}`
  if (record.restricted !== undefined && typeof record.restricted !== 'boolean') return '.restricted: must be true or false'
  if (record.restricted === true) {
    // A field this version does not know could be the content under another name.
    if (Object.keys(record).some((field) => !RESTRICTED_FIELDS.has(field))) return ': is restricted and may hold only where to ask'
    return isWords(record.ask) ? null : `.ask: ${TEXT}`
  }
  if (!isWords(record.words)) return `.words: ${TEXT}`
  return record.link === undefined || isLink(record.link) ? null : `.link: must be an HTTP or HTTPS address of up to ${RECORD_LINK_LIMIT} characters, without a password`
}

function decisionProblem(record: Record<string, unknown>): string | null {
  if (!isWords(record.by)) return '.by: a decision names the person who made it'
  if (!DECISIONS.includes(record.decision)) return '.decision: must be "accepted", "exception" or "change needed"'
  if (!isWords(record.reason)) return `.reason: ${TEXT}`
  return record.decision !== 'exception' || isCalendarDate(record.until) ? null : `.until: ${DATE}`
}

/** What a decision cannot be: evidence, or anything an agent wrote. A kind this version does not know may be one. */
const mayDecide = (record: Record<string, unknown>): boolean => record.kind !== 'evidence' && !isAgent(record.by)

function unreadRecord(record: unknown): UnreadRecord[] {
  if (!isRecord(record)) return []
  const { policy, check, target, at } = record
  if (!isWords(policy) || !isWords(check) || !isWords(target)) return []
  return [{ policy, check, target, ...(isMoment(at) ? { at: at as string } : {}), mayDecide: mayDecide(record) }]
}

const readingOf = new WeakMap<readonly unknown[], PolicyRecordReading>()

/** Reads the `policyRecords` of a diagram, which stay as they are. The same list gives the same reading. */
export function readPolicyRecords(raw: unknown): PolicyRecordReading {
  if (raw === undefined) return { records: [], unread: [], warnings: [] }
  if (!Array.isArray(raw)) return { records: [], unread: [], warnings: [`policyRecords: must be a list, ${NOT_USED}`] }
  const known = readingOf.get(raw)
  if (known !== undefined) return known

  const problems = raw.map(policyRecordProblem)
  // Two people may each have added a record under one id. Using only one of them could hide a decision, so neither is used.
  const uses = new Map<string, number>()
  raw.forEach((record: CheckRecord, at) => problems[at] === null && uses.set(record.id, (uses.get(record.id) ?? 0) + 1))
  raw.forEach((record: CheckRecord, at) => {
    if (problems[at] === null && uses.get(record.id)! > 1) problems[at] = '.id: is used by another record'
  })
  const reading = {
    records: raw.filter((_record, at) => problems[at] === null) as CheckRecord[],
    unread: raw.flatMap((record: unknown, at) => (problems[at] === null ? [] : unreadRecord(record))),
    warnings: problems.flatMap((problem, at) => (problem === null ? [] : [`policyRecords[${at}]${problem}, ${NOT_USED}`])),
  }
  readingOf.set(raw, reading)
  return reading
}
