import { isKindOf } from '../packs/resolve.ts'
import type { PackManifest } from '../packs/types.ts'
import type { Model } from '../model/types.ts'
import { matchingTargets, runRules } from '../rules/engine.ts'
import type { Finding } from '../rules/types.ts'
import type { Challenge, Goal, GoalState } from './types.ts'

/**
 * How the drawing stands against each of the challenge's goals. A question that was put aside still
 * counts as a question asked, and one asked gently does not: a quiet goal is met once its rule asks
 * nothing in its own voice, so a design that has answered it, and is left with a check, is done.
 */
export function checkGoals(challenge: Challenge, model: Model, packs: readonly PackManifest[]): GoalState[] {
  const raised = runRules(model, packs, { includeDismissed: true })
  const voice = new Map(packs.flatMap((pack) => (pack.rules ?? []).map((rule): [string, Finding['severity']] => [rule.id, rule.severity])))
  return challenge.goals.map((goal): GoalState => ({ goal, met: met(goal) }))

  function met(goal: Goal): boolean {
    if (goal.kind === 'quiet') return !raised.some((finding) => finding.ruleId === goal.ruleId && counts(finding))
    if (goal.kind === 'hasBlock') return matchingTargets(model, packs, [goal.type], goal.when).length >= (goal.atLeast ?? 1)
    return matchingTargets(model, packs, ['edge'], goal.when).some((link) => {
      if (!('from' in link)) return false
      const from = model.nodes.find((node) => node.id === link.from)
      const to = model.nodes.find((node) => node.id === link.to)
      return from !== undefined && to !== undefined && isKindOf(packs, from.type, goal.from) && isKindOf(packs, to.type, goal.to)
    })
  }

  /**
   * Whether a question counts against a quiet goal: one asked in the rule's own voice. A rule that
   * speaks more strongly elsewhere asks at Info only to say "check this", which the design has
   * answered. A rule that speaks only at Info is never gentle about what it asks, so its question
   * counts like any other.
   */
  function counts(finding: Finding): boolean {
    return finding.severity !== 'info' || voice.get(finding.ruleId) === 'info'
  }
}

/** Whether every goal is met. A challenge with no goals at all is never cleared. */
export function allMet(states: readonly GoalState[]): boolean {
  return states.length > 0 && states.every((state) => state.met)
}
