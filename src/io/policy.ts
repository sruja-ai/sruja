import { isRecord, isText } from '../model/guards.ts'
import { checkCondition } from '../packs/validate.ts'
import type { PackManifest } from '../packs/types.ts'
import type { Condition } from '../rules/conditions.ts'
import type { ConditionRule, Severity } from '../rules/types.ts'
import type { Finding, Target } from '../rules/types.ts'
import { matchingTargets, runRules } from '../rules/engine.ts'
import { namesOfTargets } from './targetName.ts'
import type { Model } from '../model/types.ts'

/*
 * A policy is a rule pack that is only data (spec 04). Anyone can write and share one; this app
 * reads it, checks a diagram against it with the same rule engine every pack uses, and says what
 * it does not reach. Nothing in a policy is run as code, and what it says about a drawing is
 * advisory: coverage and questions, never a grade.
 */

/** A policy, once it has been read and checked. */
export type Policy = {
  schemaVersion: 1
  id: string
  name: string
  version: string
  maintainer: string
  description: string
  /** Checks written as data: to whom each applies, what it asks about, and the question to answer. */
  rules: readonly ConditionRule[]
}

export type PolicyCheck = { ok: true; policy: Policy } | { ok: false; errors: string[] }

const SEVERITIES: readonly Severity[] = ['high', 'warn', 'info']

/** Reads a policy from data, saying each thing that is not right about it in plain words. */
export function parsePolicy(input: unknown): PolicyCheck {
  if (!isRecord(input)) return { ok: false, errors: ['the policy: must be an object'] }
  const errors: string[] = []

  if (input.schemaVersion !== 1) errors.push(`schemaVersion: is ${String(input.schemaVersion)}, and this app reads 1`)
  for (const key of ['id', 'name', 'version', 'maintainer', 'description'] as const) text(input[key], key, errors)
  if (isText(input.id) && input.id === '') errors.push('id: must not be empty')

  const rules: ConditionRule[] = []
  if (!Array.isArray(input.rules)) {
    errors.push('rules: must be a list of checks')
  } else if (input.rules.length === 0) {
    errors.push('rules: must hold at least one check')
  } else {
    const ids = new Set<string>()
    input.rules.forEach((rule, index) => {
      const where = `rules[${index}]`
      if (isRecord(rule) && isText(rule.id)) {
        if (ids.has(rule.id)) errors.push(`${where}.id: "${rule.id}" is already used by another check in this policy`)
        ids.add(rule.id)
      }
      readRule(rule, where, errors, rules)
    })
  }

  return errors.length === 0
    ? { ok: true, policy: { schemaVersion: 1, id: input.id as string, name: input.name as string, version: input.version as string, maintainer: input.maintainer as string, description: input.description as string, rules } }
    : { ok: false, errors }
}

/** Reads one check. A check that carries code is refused: a policy is only data. */
function readRule(value: unknown, where: string, errors: string[], rules: ConditionRule[]): void {
  if (!isRecord(value)) {
    errors.push(`${where}: must be an object`)
    return
  }
  if ('evaluate' in value) {
    errors.push(`${where}.evaluate: a policy may not hold code`)
    return
  }
  const before = errors.length
  text(value.id, `${where}.id`, errors)
  if (isText(value.id) && value.id.trim() === '') errors.push(`${where}.id: must not be empty`)
  if (!SEVERITIES.includes(value.severity as Severity)) errors.push(`${where}.severity: must be one of "high", "warn", "info"`)
  text(value.question, `${where}.question`, errors)
  text(value.why, `${where}.why`, errors)
  if (value.suggestion !== undefined) text(value.suggestion, `${where}.suggestion`, errors)
  if (!Array.isArray(value.appliesTo) || value.appliesTo.length === 0 || !value.appliesTo.every(isText)) {
    errors.push(`${where}.appliesTo: must name at least one block type, "edge", "node" or "#tag"`)
    return
  }
  if (value.when !== undefined) checkCondition(value.when, `${where}.when`, errors)

  if (errors.length === before) rules.push(value as unknown as ConditionRule)
}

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

type CheckDescription = Pick<ConditionRule, 'question' | 'why' | 'suggestion'> & { ruleId: string }

export type RaisedCheck = CheckDescription & {
  status: 'raised'
  missingInformation: boolean
  findings: readonly Finding[]
}

export type CheckResult =
  | (CheckDescription & { status: 'noTargets'; appliesTo: readonly string[] })
  | RaisedCheck
  | (CheckDescription & { status: 'notRaised'; missingInformation: boolean })

export function coverageOf(model: Model, packs: readonly PackManifest[], policy: Policy): { of: number; checks: CheckResult[] } {
  let runId = policy.id
  while (packs.some((pack) => pack.id === runId)) runId += ' (policy)'
  const active = [...packs, asPack(policy, runId)]
  const byRule = new Map<string, Finding[]>()
  // Review dismissals use rule IDs without a policy ID. The policy sheet has its own set-aside reasons.
  for (const finding of runRules(model, active, { includeDismissed: true })) {
    if (finding.packId !== runId) continue
    const findings = byRule.get(finding.ruleId)
    if (findings) findings.push(finding)
    else byRule.set(finding.ruleId, [finding])
  }

  const checks = policy.rules.map((rule): CheckResult => {
    const description: CheckDescription = { ruleId: rule.id, question: rule.question, why: rule.why, suggestion: rule.suggestion }
    const targets = matchingTargets(model, active, rule.appliesTo)
    if (targets.length === 0) return { ...description, status: 'noTargets', appliesTo: rule.appliesTo }

    const props = conditionProps(rule.when)
    const findings = byRule.get(rule.id)
    if (!findings) return { ...description, status: 'notRaised', missingInformation: hasMissingInformation(props, targets) }

    const targetIds = new Set(findings.map((finding) => finding.targetId))
    const questionTargets = targets.filter((target) => targetIds.has(target.id))
    return { ...description, status: 'raised', findings, missingInformation: hasMissingInformation(props, questionTargets) }
  })
  return { of: policy.rules.length, checks }
}

/** Properties the condition checks on the target itself. */
function conditionProps(condition: Condition | undefined): readonly string[] {
  if (condition === undefined) return []
  if ('all' in condition) return condition.all.flatMap(conditionProps)
  if ('any' in condition) return condition.any.flatMap(conditionProps)
  if ('not' in condition) return conditionProps(condition.not)
  return condition.prop === undefined ? [] : [condition.prop]
}

function hasMissingInformation(props: readonly string[], targets: readonly Target[]): boolean {
  return targets.some((target) => props.some((prop) => {
    const value = target.props[prop]
    return !Object.hasOwn(target.props, prop) || value === undefined || value === null || value === ''
  }))
}

/** The names of what a check is about, in the words of the drawing. A name said twice is said once. */
export function aboutOf(model: Model, findings: readonly Finding[]): string {
  return [...new Set(namesOfTargets(model, findings))].join(', ')
}

/** Re-exported so the sheet can say where a target sits, as the review does. */
export type { Target }

/* ---- The reading of a condition, shared with the pack format ---- */

function text(value: unknown, where: string, errors: string[]): void {
  if (value === undefined) errors.push(`${where}: is missing`)
  else if (!isText(value)) errors.push(`${where}: must be text`)
}

export type { Condition }
