import type { Question } from '../rules/engine.ts'
import { findingKey } from '../rules/types.ts'
import type { Finding } from '../rules/types.ts'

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
