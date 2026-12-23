import type { PackManifest } from '../packs/types.ts'
import type { Condition } from '../rules/conditions.ts'
import { missingProperties } from '../rules/conditions.ts'
import type { ConditionRule } from '../rules/types.ts'
import type { Policy } from '../rules/policyFormat.ts'
import type { Finding, Target } from '../rules/types.ts'
import { ruleScope, runRules } from '../rules/engine.ts'
import { readableControl, type CheckControl } from '../rules/policyControl.ts'
import { namesOfTargets } from './targetName.ts'
import type { Model } from '../model/types.ts'

/*
 * A policy is a rule pack that is only data (spec 04). Anyone can write and share one; this app
 * reads it, checks a diagram against it with the same rule engine every pack uses, and says what
 * it does not reach. Nothing in a policy is run as code, and what it says about a drawing is
 * advisory: coverage and questions, never a grade.
 */

/**
 * The policy as a rule pack, so the engine every pack uses can run it. A pack with no palette adds
 * no blocks, and its notice says what a policy is for. With `runId`, it runs under a name no other
 * pack answers to, so a policy named as a pack can never be counted that pack's findings.
 */
export function asPack(policy: Policy, runId = policy.id): PackManifest {
  return {
    id: runId,
    name: policy.name,
    version: policy.version,
    author: policy.maintainer,
    description: policy.description,
    requires: ['core'],
    notice: 'A policy: design questions only. Not checked by anyone here, and not legal advice.',
    palette: [],
    rules: policy.rules,
  }
}

type CheckDescription = Pick<ConditionRule, 'question' | 'why' | 'suggestion'> & { ruleId: string; control?: CheckControl }
type CheckEvidence = { missingInformation: boolean; missingDetails?: string }

export type RaisedCheck = CheckDescription & CheckEvidence & {
  status: 'raised'
  findings: readonly Finding[]
}

export type CheckResult =
  | (CheckDescription & { status: 'disabled' })
  | (CheckDescription & { status: 'noTargets'; appliesTo: readonly string[] })
  | RaisedCheck
  | (CheckDescription & CheckEvidence & { status: 'notRaised' })

/**
 * Returns what each check of a policy says of the diagram. The checks are read on their own: a question that another
 * policy of the diagram turns off is still checked here.
 */
export function coverageOf(model: Model, packs: readonly PackManifest[], policy: Policy): { of: number; checks: CheckResult[] } {
  let runId = policy.id
  while (packs.some((pack) => pack.id === runId)) runId += ' (policy)'
  const active = [...packs.map((pack) => ({ ...pack, turnsOff: undefined })), asPack(policy, runId)]
  const scope = ruleScope(model, active)
  const byRule = new Map<string, Finding[]>()
  // Review dismissals use rule IDs without a policy ID. The policy sheet has its own set-aside reasons.
  for (const finding of runRules(model, active, { includeDismissed: true })) {
    if (finding.packId !== runId) continue
    const findings = byRule.get(finding.ruleId)
    if (findings) findings.push(finding)
    else byRule.set(finding.ruleId, [finding])
  }

  const checks = policy.rules.map((rule): CheckResult => {
    const control = readableControl(rule.control)
    const description: CheckDescription = { ruleId: rule.id, question: rule.question, why: rule.why, suggestion: rule.suggestion, ...(control ? { control } : {}) }
    if (!scope.isEnabled(rule)) return { ...description, status: 'disabled' }
    const targets = scope.targetsFor(rule)
    if (targets.length === 0) return { ...description, status: 'noTargets', appliesTo: rule.appliesTo }

    const findings = byRule.get(rule.id)
    const targetIds = findings && new Set(findings.map((finding) => finding.targetId))
    const checked = targetIds ? targets.filter((target) => targetIds.has(target.id)) : targets
    const evidence = missingEvidence(model, rule.when, checked, scope.context)
    return findings
      ? { ...description, ...evidence, status: 'raised', findings }
      : { ...description, ...evidence, status: 'notRaised' }
  })
  return { of: policy.rules.length, checks }
}

const MISSING_INPUT_LIMIT = 3

function missingEvidence(model: Model, condition: Condition | undefined, targets: readonly Target[], context: Parameters<typeof missingProperties>[2]): CheckEvidence {
  if (condition === undefined) return { missingInformation: false }
  const seen = new Set<string>()
  const entries: string[] = []
  for (const { target, property } of missingProperties(condition, targets, context)) {
    const key = JSON.stringify([target.id, property])
    if (seen.has(key)) continue
    if (entries.length === MISSING_INPUT_LIMIT) {
      return { missingInformation: true, missingDetails: `Missing information for ${entries.join(', ')} and more.` }
    }
    seen.add(key)
    const [name] = namesOfTargets(model, [{ targetId: target.id }])
    const label = 'from' in target && target.label ? `${target.label} (${name})` : name
    entries.push(`${label} (${property})`)
  }
  return entries.length > 0
    ? { missingInformation: true, missingDetails: `Missing information for ${entries.join(', ')}.` }
    : { missingInformation: false }
}

/** The names of what a check is about, in the words of the drawing. A name said twice is said once. */
export function aboutOf(model: Model, findings: readonly Finding[]): string {
  return [...new Set(namesOfTargets(model, findings))].join(', ')
}

export { parsePolicy } from '../rules/policyFormat.ts'
export type { Policy, PolicyCheck } from '../rules/policyFormat.ts'

/** Re-exported so the sheet can say where a target sits, as the review does. */
export type { Target }

export type { Condition }
