import { resourceLineText } from '../../src/io/resources/resourceMatchLines.ts'
import { namesOfTargets } from '../../src/io/targetName.ts'
import type { Question } from '../../src/rules/engine.ts'
import { isPolicyPack } from '../../src/model/appliedPolicies.ts'
import { controlFields } from '../../src/rules/policyControl.ts'
import type { UnresolvedCheck } from '../../src/rules/decisionCheck.ts'
import { unknownReasonSentence } from '../../src/rules/decisionBindingWords.ts'
import { findingKey } from '../../src/rules/types.ts'
import type { Finding } from '../../src/rules/types.ts'
import { packVersionMismatches } from './packs.ts'
import { otherRecordLines, questionRecordLines } from './policyRecordLines.ts'
import type { PolicyRecordsData } from './policyRecordsData.ts'
import type { Review } from './review.ts'

const SEVERITY_MARK = { high: 'HIGH', warn: 'WARN', info: 'INFO' } as const

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`
}

/** One question as lines: its targets and classification, then what it asks, why, where it comes from and what to try. */
function questionLines(review: Review, question: Question): string[] {
  const names = namesOfTargets(review.model, question.findings)
  const kind = question.kind ?? 'advisory'
  const outcome = question.outcome === undefined ? '' : ` · ${question.outcome}`
  const lines = [
    `  ${SEVERITY_MARK[question.severity]}  ${question.packId}/${question.ruleId} · ${names.join(', ')} · ${kind}${outcome}`,
    `    ${question.question}`,
    `    Why: ${question.why}`,
  ]
  const policy = review.packs.find((pack) => pack.id === question.packId && isPolicyPack(pack))
  if (policy !== undefined) lines.push(`    From: ${policy.name}`)
  // Where a policy check comes from, whom it belongs to and what would answer it. Control characters are escaped, so the text of one cannot make up another line.
  for (const [field, label] of controlFields) {
    const written = question.control?.[field]
    if (written !== undefined) lines.push(`    ${label}: ${resourceLineText(written)}`)
  }
  if (question.suggestion !== undefined) lines.push(`    Try: ${question.suggestion}`)
  return lines
}

/** One warning line for each pack that ran at another version than the diagram asks for. The requested version is the diagram's own text, so its control characters are escaped. */
export function packWarningLines(review: Pick<Review, 'model' | 'packs'>): string[] {
  return packVersionMismatches(review).map(({ id, requested, evaluated }) =>
    `  warning: pack ${id}: requested ${requested === null ? 'version missing' : resourceLineText(requested)}, evaluated ${evaluated}`)
}

/** The pack warnings of one side of a diff, each naming the side and its diagram when it has a name. */
export function diffPackWarningLines(side: 'before' | 'after', reviews: readonly Review[]): string[] {
  return reviews.flatMap((review) => {
    const label = review.name === undefined ? side : `${side} ${resourceLineText(JSON.stringify(review.name))}`
    return packWarningLines(review).map((line) => `  ${label}: ${line.trimStart()}`)
  })
}

/** A file's review as a person reads it: a heading, then each question. With `records`, also how the check of each policy question stands. */
export function reviewText(review: Review, records?: PolicyRecordsData): string[] {
  const blocking = review.blocking.length
  const where = review.diagramId !== undefined && review.name !== undefined
    ? `${review.file.path}#${resourceLineText(review.diagramId)} (${resourceLineText(review.name)})`
    : review.file.path
  const heading = `${where} · ${plural(review.questions.length, 'question', 'questions')}${blocking > 0 ? ` · ${plural(blocking, 'blocking finding', 'blocking findings')}` : ''}`
  const lines = [heading, ...packWarningLines(review)]
  if (review.questions.length === 0) lines.push('  nothing asked')
  for (const question of review.questions) lines.push(...questionLines(review, question), ...(records ? questionRecordLines(review.model, question, records) : []))
  // Said with every review, so a question that is not asked is never mistaken for one that was settled.
  // An invariant blocks whatever a policy says, and when it was dismissed too, so it is not listed.
  const raised = new Set([...review.questions, ...review.blocking].map((one) => one.ruleId))
  for (const pack of review.packs) {
    const silent = (pack.turnsOff ?? []).filter((id) => !raised.has(id))
    if (silent.length > 0) lines.push(`  not asked, turned off by ${pack.name}: ${silent.join(', ')}`)
  }
  if (records !== undefined) lines.push(...otherRecordLines(review.model, records))
  return lines
}

/** A single finding as one line, for the gate's summary. */
function blockingLine(finding: Finding): string {
  return `  ${SEVERITY_MARK[finding.severity]}  ${finding.packId}/${finding.ruleId} · ${finding.targetId} · ${finding.question}`
}

/** One unresolved decision check as a line: which decision or record, and why in a sentence a person can act on. */
export function unresolvedLine(check: UnresolvedCheck): string {
  const where = check.decisionId !== undefined ? `decision ${check.decisionId}` : `record ${check.at ?? 0}`
  return `unresolved decision check: ${where} · ${check.reasons.map(unknownReasonSentence).join(' ')}`
}

/** The unresolved decision checks of a review under a heading with their count: each blocks the gate as an invariant does. */
export function unresolvedText(review: Review): string[] {
  if (review.unresolved.length === 0) return []
  return [
    `  → blocked by ${plural(review.unresolved.length, 'unresolved decision check', 'unresolved decision checks')}`,
    ...review.unresolved.map((check) => `  ${unresolvedLine(check)}`),
  ]
}

/**
 * The gate's own summary: every invariant finding blocks, including those hidden from the
 * visible review by a dismissal or an answer, so each hidden one is repeated here with why; and
 * every unresolved decision check is listed with its reasons.
 */
export function blockingText(review: Review): string[] {
  const lines: string[] = []
  if (review.blocking.length > 0) {
    const dismissed = new Set(review.model.dismissed)
    const visible = new Set(review.findings.map(findingKey))
    const hidden = review.blocking.filter((finding) => !visible.has(findingKey(finding)))
    const reasonOf = (finding: Finding) =>
      dismissed.has(findingKey(finding)) ? 'dismissed in the drawing' : 'answered with a comment in the drawing'
    lines.push(
      `  → blocked by ${plural(review.blocking.length, 'invariant finding', 'invariant findings')}`,
      ...hidden.map((finding) => `${blockingLine(finding)} (${reasonOf(finding)})`),
    )
  }
  lines.push(...unresolvedText(review))
  return lines
}
