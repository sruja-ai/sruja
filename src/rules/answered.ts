import type { Model } from '../model/types.ts'
import { mergeFindings, questionKey } from './engine.ts'
import { findingCardKey } from './types.ts'
import type { Finding } from './types.ts'

/**
 * The findings still worth showing: a question answered with a comment (spec 15) is no longer
 * asked, since its answer sits on its card and beside its block. Each finding is known by the card
 * the review groups it into, which is the key an answer is kept under. Dismissed findings are left
 * out by the caller, which reads them from the drawing first.
 */
export function unansweredFindings(model: Model, findings: readonly Finding[]): Finding[] {
  const answered = new Set((model.comments ?? []).map((comment) => comment.target))
  if (answered.size === 0) return [...findings]
  const cardOf = new Map<string, string>()
  for (const question of mergeFindings(findings)) {
    const key = questionKey(question)
    for (const finding of question.findings) cardOf.set(findingCardKey(finding), key)
  }
  return findings.filter((finding) => !answered.has(cardOf.get(findingCardKey(finding)) ?? ''))
}
