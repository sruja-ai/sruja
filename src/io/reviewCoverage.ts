import { policiesOf } from '../model/appliedPolicies.ts'
import { stableText } from '../model/stableText.ts'
import type { Model } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import { runRules } from '../rules/engine.ts'
import type { Finding } from '../rules/types.ts'

/** Compare the full policy definitions, including check metadata, independently of list order. */
export function changedPolicyIds(before: Model, after: Model): string[] {
  const byId = (model: Model) => new Map(policiesOf(model).map(policy => [policy.id, stableText(policy)]))
  const earlier = byId(before)
  const later = byId(after)
  return [...new Set([...earlier.keys(), ...later.keys()])].filter(id => earlier.get(id) !== later.get(id)).sort()
}

const identity = (f: Finding) => JSON.stringify([f.packId, f.ruleId, f.targetId, f.propertyKey])

/**
 * A disappearing finding is not a repair if the earlier review settings would still
 * raise it on the proposed drawing. Match individual targets even on a merged card.
 * Only rerun when something about the checks or their visibility changed.
 */
export function withdrawnFindings(
  before: Model, after: Model, earlier: readonly Finding[], later: readonly Finding[], packs: readonly PackManifest[],
): Set<Finding> {
  const sameList = (a?: readonly string[], b?: readonly string[]) => stableText(a ?? []) === stableText(b ?? [])
  if (sameList(before.enabledRules, after.enabledRules) && sameList(before.dismissed, after.dismissed) &&
    stableText(before.packs) === stableText(after.packs) && !changedPolicyIds(before, after).length) return new Set()
  const active = new Set(later.map(identity))
  const missing = earlier.filter(f => !active.has(identity(f)))
  if (!missing.length) return new Set()
  const underPreviousRules = runRules({
    ...after, policies: before.policies, enabledRules: before.enabledRules, dismissed: before.dismissed,
  }, packs, { includeDismissed: true })
  const outstanding = new Set(underPreviousRules.map(identity))
  return new Set(missing.filter(f => outstanding.has(identity(f))))
}

export function withdrawalLine(finding: Finding, name: string): string {
  return `No longer shown under current review settings · ${finding.ruleId} · ${name} · ${finding.question}`
}
