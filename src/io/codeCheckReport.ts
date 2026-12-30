import { isNumber, isRecord, isText } from '../model/guards.ts'

/*
 * A code check hands an agent one request and a short list of repository targets, and reads the
 * reply back here as plain JSON: {request, findings}. The reply is untrusted — it may be
 * malformed, stale, incomplete, or written to make an unproven claim look settled — so one reader
 * keeps every check together: the size and shape of the report, the request it answers, exactly
 * one finding per asked target and none besides, and evidence that stays inside the repository.
 * Nothing here reads or writes anything: the caller owns both ends of the exchange.
 */

/** What one asked target concluded, with where in the repository the evidence sits, when there is any. */
export type CodeFinding = {
  target: string
  status: 'supported' | 'contradicted' | 'inconclusive'
  reason: string
  file?: string
  line?: number
}

/** The largest reply the reader takes, in characters. */
const MAX_TEXT = 20_000
/** The most targets one check may ask about. */
const MAX_TARGETS = 20
/** The most a reason may say, once trimmed. */
const MAX_REASON = 600

const STATUSES = new Set(['supported', 'contradicted', 'inconclusive'])
const FINDING_KEYS = new Set(['target', 'status', 'reason', 'file', 'line'])

const isStatus = (value: unknown): value is CodeFinding['status'] => isText(value) && STATUSES.has(value)

/** A path into the repository: relative, no drive or URI scheme, no `..`, backslash or control characters. */
function isRepoFile(value: unknown): value is string {
  if (!isText(value) || !value || value.includes('\\') || value.includes(':')) return false
  if (/[\u0000-\u001f\u007f]/.test(value)) return false
  return value.split('/').every((part) => part !== '' && part !== '.' && part !== '..')
}

/** A line a person could mean: whole, positive and safe. */
function isLine(value: unknown): value is number {
  return isNumber(value) && Number.isSafeInteger(value) && value >= 1
}

/** One finding as the report states it, or null when any part is missing, misshapen or unsafe. */
function readFinding(value: unknown): CodeFinding | null {
  if (!isRecord(value) || !Object.keys(value).every((key) => FINDING_KEYS.has(key))) return null
  if (!isText(value.target) || !isText(value.reason)) return null
  if (!isStatus(value.status)) return null
  const reason = value.reason.trim()
  if (!reason || reason.length > MAX_REASON) return null
  // Evidence travels as a pair: required once a claim is settled, optional while it is not.
  const located = value.file !== undefined || value.line !== undefined
  if (located && (!isRepoFile(value.file) || !isLine(value.line))) return null
  if (value.status !== 'inconclusive' && !located) return null
  return { target: value.target, status: value.status, reason, ...(located && { file: value.file, line: value.line }) }
}

/**
 * Reads a reply for `request` about `targets`. Returns one finding per asked target, in the order
 * the targets were asked, or null when the text is oversized or unparsable, answers another
 * request, or any finding is misshapen, duplicated, unasked, unproven or points outside the
 * repository. Asking for no target, or more than the reader takes, rejects the reply too.
 */
export function readCodeReport(text: string, request: string, targets: readonly string[]): CodeFinding[] | null {
  if (text.length > MAX_TEXT) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return null
  }
  if (!isRecord(parsed)) return null
  if (!Object.keys(parsed).every((key) => key === 'request' || key === 'findings')) return null
  if (parsed.request !== request || !Array.isArray(parsed.findings)) return null
  const asked = [...new Set(targets)]
  if (asked.length < 1 || asked.length > MAX_TARGETS) return null
  const askedSet = new Set(asked)
  const byTarget = new Map<string, CodeFinding>()
  for (const raw of parsed.findings) {
    const finding = readFinding(raw)
    if (!finding || !askedSet.has(finding.target) || byTarget.has(finding.target)) return null
    byTarget.set(finding.target, finding)
  }
  const ordered: CodeFinding[] = []
  for (const target of asked) {
    const finding = byTarget.get(target)
    if (!finding) return null
    ordered.push(finding)
  }
  return ordered
}
