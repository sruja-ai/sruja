import { reviewCounts } from '../io/reviewCounts.ts'
import type { Model } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import { mergeFindings, questionKey, runRules } from '../rules/engine.ts'
import { findingCardKey, findingKey } from '../rules/types.ts'
import type { Finding } from '../rules/types.ts'
import { openInvestigations } from './prioritySections.ts'

/**
 * The findings of a diagram by their standing, from the rules with the dismissed ones included. The ones put
 * aside are worked out here, only to offer them back, and the ones answered with a comment (spec 15) are gathered
 * to show what was answered. Each finding is known by the card the review groups it into, which is the key an
 * answer is kept under. The invariants are counted here too, put aside or answered or not, since neither keeps
 * one out of the CLI's `blocking`. Proven breaks are counted apart from the ones that rest on an unconfirmed
 * value: those ask a person to confirm it, and a new sketch is full of them.
 */
export function findingsByStanding(model: Model, packs: readonly PackManifest[]): {
  putAside: Finding[]
  answered: Finding[]
  broken: number
  toConfirm: number
  investigations: ReturnType<typeof openInvestigations>
} {
  const dismissed = new Set(model.dismissed)
  const answeredKeys = new Set((model.comments ?? []).map((comment) => comment.target))
  const included = runRules(model, packs, { includeDismissed: true })
  const cardOf = new Map<string, string>()
  const all = mergeFindings(included)
  const counts = reviewCounts(all)
  for (const question of all) {
    const key = questionKey(question)
    for (const finding of question.findings) cardOf.set(findingCardKey(finding), key)
  }
  return {
    investigations: openInvestigations(model, included),
    putAside: included.filter((finding) => dismissed.has(findingKey(finding))),
    answered: included.filter((finding) => !dismissed.has(findingKey(finding)) && answeredKeys.has(cardOf.get(findingCardKey(finding)) ?? '')),
    broken: counts.proven,
    toConfirm: counts.unverified,
  }
}
