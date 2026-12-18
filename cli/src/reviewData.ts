import type { Question } from '../../src/rules/engine.ts'
import { findingKey } from '../../src/rules/types.ts'
import type { Review } from './review.ts'

/** One question as data: its classification, its words, and what it is about. */
export function questionData(question: Question): Record<string, unknown> {
  return {
    ruleId: question.ruleId,
    packId: question.packId,
    severity: question.severity,
    kind: question.kind ?? 'advisory',
    ...(question.outcome === undefined ? {} : { outcome: question.outcome }),
    question: question.question,
    why: question.why,
    ...(question.suggestion === undefined ? {} : { suggestion: question.suggestion }),
    targets: question.findings.map((finding) => finding.targetId),
  }
}

/** A review as data: the file and its revision, the packs that ran, and the questions with their classification. */
export function reviewData(review: Review): Record<string, unknown> {
  return {
    file: review.file.path,
    ...(review.name === undefined ? {} : { name: review.name }),
    revision: review.file.revision,
    packs: review.packs.map((pack) => ({ id: pack.id, version: pack.version })),
    questions: review.questions.map(questionData),
    // One key per question: a block with two unconfirmed properties is asked about twice, but listed once.
    blocking: [...new Set(review.blocking.map(findingKey))],
  }
}
