import { isNumber, isRecord, isText } from '../model/guards.ts'

/** A coding agent’s claim about a diagram item. A citation still needs a reader to check it. */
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
  if (!isText(value) || !value || value.trim() !== value || value.includes('\\') || value.includes(':')) return false
  if (/\p{Cc}/u.test(value)) return false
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
  const finding = { target: value.target, status: value.status, reason }
  if (value.file === undefined && value.line === undefined) return value.status === 'inconclusive' ? finding : null
  if (!isRepoFile(value.file) || !isLine(value.line)) return null
  return { ...finding, file: value.file, line: value.line }
}

/** Require one result per requested item and reject the entire reply on a mismatch. */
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
