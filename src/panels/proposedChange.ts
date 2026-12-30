import type { FindingChanges } from '../io/findingChanges.ts'
import type { ProposedChange } from '../io/proposedChange.ts'
import type { Decision, Model } from '../model/types.ts'
import { packRegistry } from '../packs/appRegistry.ts'
import type { Finding } from '../rules/types.ts'

/*
 * The proposal panel's pure helpers: which items go together when one is declined or accepted,
 * which decisions a change addresses, and which packs a draft needs that are not installed.
 */

/** The items declined or accepted together with the item at `index`: its whole group when it has one, or it alone. */
function groupOf(plan: ProposedChange, index: number): number[] {
  const group = plan.items[index]?.group
  if (group === undefined) return [index]
  return plan.items.flatMap((item, at) => (item.group === group ? [at] : []))
}

/** `accepted` and `rejected` after the item at `index`, with its group, is declined. Returns new sets and leaves the given ones as they were. */
export function declineGroup(accepted: Set<number>, rejected: Set<number>, plan: ProposedChange, index: number): { accepted: Set<number>; rejected: Set<number> } {
  const declined = groupOf(plan, index)
  return {
    accepted: new Set([...accepted].filter((at) => !declined.includes(at))),
    rejected: new Set([...rejected, ...declined]),
  }
}

/** `accepted` and `rejected` after the item at `index`, with its group, is accepted. Returns new sets and leaves the given ones as they were. */
export function acceptGroup(accepted: Set<number>, rejected: Set<number>, plan: ProposedChange, index: number): { accepted: Set<number>; rejected: Set<number> } {
  const taken = groupOf(plan, index)
  return {
    accepted: new Set([...accepted, ...taken]),
    rejected: new Set([...rejected].filter((at) => !taken.includes(at))),
  }
}

/** Each settled finding that was a violated invariant speaking for a bound decision, with that decision from the model. A finding whose decision the model does not hold is left out. */
export function addressedDecisions(model: Model, changes: FindingChanges): { finding: Finding; decision: Decision }[] {
  return changes.settled.flatMap((finding) => {
    const decisionId = finding.decisionBinding?.decisionId
    if (finding.outcome !== 'violated' || decisionId === undefined) return []
    const decision = model.decisions?.find((one) => one.id === decisionId)
    return decision ? [{ finding, decision }] : []
  })
}

/** The ids of the packs a draft lists that this copy of the app cannot run, so their questions were not asked of it. */
export function leftOutPacks(draft: Model): string[] {
  return packRegistry.activeFor(draft.packs).leftOut.map((leftOut) => leftOut.id)
}
