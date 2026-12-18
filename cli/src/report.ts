import { namesOfTargets } from '../../src/io/targetName.ts'
import type { Question } from '../../src/rules/engine.ts'
import { findingKey } from '../../src/rules/types.ts'
import type { Finding } from '../../src/rules/types.ts'
import type { Review } from './review.ts'

const SEVERITY_MARK = { high: 'HIGH', warn: 'WARN', info: 'INFO' } as const

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`
}

/** One question as lines: its targets and classification, then what it asks, why, and what to try. */
function questionLines(review: Review, question: Question): string[] {
  const names = namesOfTargets(review.model, question.findings)
  const kind = question.kind ?? 'advisory'
  const outcome = question.outcome === undefined ? '' : ` · ${question.outcome}`
  const lines = [
    `  ${SEVERITY_MARK[question.severity]}  ${question.packId}/${question.ruleId} · ${names.join(', ')} · ${kind}${outcome}`,
    `    ${question.question}`,
    `    Why: ${question.why}`,
  ]
  if (question.suggestion !== undefined) lines.push(`    Try: ${question.suggestion}`)
  return lines
}

/** A file's review as a person reads it: a heading, then each question. */
export function reviewText(review: Review): string[] {
  const blocking = review.blocking.length
  const heading = `${review.file.path} · ${plural(review.questions.length, 'question', 'questions')}${blocking > 0 ? ` · ${plural(blocking, 'blocking finding', 'blocking findings')}` : ''}`
  const lines = [heading]
  if (review.questions.length === 0) lines.push('  nothing asked')
  for (const question of review.questions) lines.push(...questionLines(review, question))
  return lines
}

/** A single finding as one line, for the gate's summary. */
function blockingLine(finding: Finding): string {
  return `  ${SEVERITY_MARK[finding.severity]}  ${finding.packId}/${finding.ruleId} · ${finding.targetId} · ${finding.question}`
}

/**
 * The gate's own summary: every invariant finding blocks, including those dismissed in the
 * drawing, so a dismissed one that is not in the visible review is repeated here.
 */
export function blockingText(review: Review): string[] {
  if (review.blocking.length === 0) return []
  const dismissed = new Set(review.model.dismissed)
  const hidden = review.blocking.filter((finding) => dismissed.has(findingKey(finding)))
  return [
    `  → blocked by ${plural(review.blocking.length, 'invariant finding', 'invariant findings')}`,
    ...hidden.map((finding) => `${blockingLine(finding)} (dismissed in the drawing)`),
  ]
}

/** A review as data, with each part labelled: what the file is, what ran, and what was asked. */
export function reviewJson(review: Review): Record<string, unknown> {
  return {
    file: review.file.path,
    ...(review.name === undefined ? {} : { name: review.name }),
    revision: review.file.revision,
    packs: review.packs.map((pack) => ({ id: pack.id, version: pack.version })),
    questions: review.questions.map((question) => ({
      ruleId: question.ruleId,
      packId: question.packId,
      severity: question.severity,
      kind: question.kind ?? 'advisory',
      ...(question.outcome === undefined ? {} : { outcome: question.outcome }),
      question: question.question,
      why: question.why,
      ...(question.suggestion === undefined ? {} : { suggestion: question.suggestion }),
      targets: question.findings.map((finding) => finding.targetId),
    })),
    blocking: review.blocking.map(findingKey),
  }
}
