import { isKindOf } from '../packs/resolve.ts'
import type { PackManifest } from '../packs/types.ts'
import type { Model } from '../model/types.ts'
import { matchingTargets, runRules } from '../rules/engine.ts'
import type { Challenge, Goal, GoalState } from './types.ts'

/**
 * How the drawing stands against each of the challenge's goals. A question that was put aside
 * still counts as a question asked, so a quiet goal is met only when its rule asks nothing at all.
 */
export function checkGoals(challenge: Challenge, model: Model, packs: readonly PackManifest[]): GoalState[] {
  const asked = runRules(model, packs, { includeDismissed: true })
  return challenge.goals.map((goal): GoalState => ({ goal, met: met(goal) }))

  function met(goal: Goal): boolean {
    if (goal.kind === 'quiet') return !asked.some((finding) => finding.ruleId === goal.ruleId)
    if (goal.kind === 'hasBlock') return matchingTargets(model, packs, [goal.type], goal.when).length >= (goal.atLeast ?? 1)
    return matchingTargets(model, packs, ['edge'], goal.when).some((link) => {
      if (!('from' in link)) return false
      const from = model.nodes.find((node) => node.id === link.from)
      const to = model.nodes.find((node) => node.id === link.to)
      return from !== undefined && to !== undefined && isKindOf(packs, from.type, goal.from) && isKindOf(packs, to.type, goal.to)
    })
  }
}

/** Whether every goal is met. A challenge with no goals at all is never cleared. */
export function allMet(states: readonly GoalState[]): boolean {
  return states.length > 0 && states.every((state) => state.met)
}
