import type { Question } from '../../src/rules/engine.ts'
import { isPolicyPack } from '../../src/model/appliedPolicies.ts'
import { findingKey } from '../../src/rules/types.ts'
import type { Finding } from '../../src/rules/types.ts'
import type { PolicyRecordsData } from './policyRecordsData.ts'
import type { Review } from './review.ts'

/** One question as data: its classification, its words, what it is about, and, for a policy check, where it comes from. */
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
    ...(question.control === undefined ? {} : { control: question.control }),
    targets: question.findings.map((finding) => finding.targetId),
  }
}

/**
 * The findings the gate blocks on, as data: the tuple the surfaces are compared by, one per
 * rule and target, with the classification kept rather than flattened to a key.
 */
export function blockingData(findings: readonly Finding[]): Record<string, unknown>[] {
  const byKey = new Map<string, Record<string, unknown>>()
  for (const finding of findings) {
    byKey.set(findingKey(finding), {
      ruleId: finding.ruleId,
      targetId: finding.targetId,
      severity: finding.severity,
      kind: finding.kind ?? 'advisory',
      outcome: finding.outcome ?? 'violated',
    })
  }
  return [...byKey.values()]
}

/** The packs that ran, as data. A policy of the diagram has its name too, and any pack the questions it turns off. */
export function packsData(packs: Review['packs']): Record<string, unknown>[] {
  return packs.map((pack) => ({ id: pack.id, version: pack.version, ...(isPolicyPack(pack) ? { name: pack.name } : {}), ...(pack.turnsOff === undefined || pack.turnsOff.length === 0 ? {} : { turnsOff: pack.turnsOff }) }))
}

/** A review as data: the file and its revision, the packs that ran, and the questions with their classification. With `records`, also how its policy checks stand. */
export function reviewData(review: Review, records?: PolicyRecordsData): Record<string, unknown> {
  return {
    file: review.file.path,
    ...(review.name === undefined ? {} : { name: review.name }),
    revision: review.file.revision,
    packs: packsData(review.packs),
    questions: review.questions.map(questionData),
    blocking: blockingData(review.blocking),
    ...(records && { policyRecords: records }),
  }
}
