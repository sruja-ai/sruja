import type { Model } from '../model/types.ts'
import { mergeFindings, presentationKey, questionKey } from './engine.ts'
import { findingKey } from './types.ts'
import type { Finding } from './types.ts'

/**
 * The findings still worth showing: a question answered with a comment (spec 15) is no longer
 * asked, since its answer sits on its card and beside its block. Each finding is known by the card
 * the review groups it into, and by how that card came out: an answer given to one certainty of a
 * question is not taken for an answer to another, while an answer saved under the question's own
 * key by an older version still answers the whole family. Dismissed findings are left out by the
 * caller, which reads them from the drawing first.
 */
export function unansweredFindings(model: Model, findings: readonly Finding[]): Finding[] {
  const answered = new Set((model.comments ?? []).map((comment) => comment.target))
  if (answered.size === 0) return [...findings]
  const keysOf = new Map<string, string[]>()
  for (const question of mergeFindings(findings)) {
    const keys = [questionKey(question), presentationKey(question)]
    for (const finding of question.findings) keysOf.set(findingKey(finding), keys)
  }
  return findings.filter((finding) => !(keysOf.get(findingKey(finding)) ?? []).some((key) => answered.has(key)))
}
