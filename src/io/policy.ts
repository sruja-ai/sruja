import { isBag as isRecord, isText } from '../model/guards.ts'
import type { PackManifest } from '../packs/types.ts'
import { CONDITION_KEYS } from '../rules/conditions.ts'
import type { Condition } from '../rules/conditions.ts'
import type { ConditionRule, Severity } from '../rules/types.ts'
import type { Finding, Target } from '../rules/types.ts'
import { runRules } from '../rules/engine.ts'
import type { Model } from '../model/types.ts'
import type { PackManifest as Packs } from '../packs/types.ts'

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
  let allRead = true
  if (!Array.isArray(input.rules)) {
    errors.push('rules: must be a list of checks')
    allRead = false
  } else if (input.rules.length === 0) {
    errors.push('rules: must hold at least one check')
    allRead = false
  } else input.rules.forEach((rule, index) => readRule(rule, `rules[${index}]`, errors, rules, () => (allRead = false)))

  return errors.length === 0 && allRead
    ? { ok: true, policy: { schemaVersion: 1, id: input.id as string, name: input.name as string, version: input.version as string, maintainer: input.maintainer as string, description: input.description as string, rules } }
    : { ok: false, errors }
}

/** Reads one check. A check that carries code is refused: a policy is only data. */
function readRule(value: unknown, where: string, errors: string[], rules: ConditionRule[], miss: () => void): void {
  if (!isRecord(value)) {
    errors.push(`${where}: must be an object`)
    miss()
    return
  }
  if (value.evaluate !== undefined) {
    errors.push(`${where}.evaluate: a policy may not hold code`)
    miss()
    return
  }
  text(value.id, `${where}.id`, errors)
  if (!SEVERITIES.includes(value.severity as Severity)) errors.push(`${where}.severity: must be one of "high", "warn", "info"`)
  text(value.question, `${where}.question`, errors)
  text(value.why, `${where}.why`, errors)
  if (value.suggestion !== undefined) text(value.suggestion, `${where}.suggestion`, errors)
  if (!Array.isArray(value.appliesTo) || value.appliesTo.length === 0 || !value.appliesTo.every(isText)) {
    errors.push(`${where}.appliesTo: must name at least one block type, "edge", "node" or "#tag"`)
    return
  }
  if (value.when !== undefined) checkCondition(value.when, `${where}.when`, errors)

  if (errors.some((error) => error.startsWith(where))) {
    miss()
    return
  }
  rules.push(value as unknown as ConditionRule)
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

/** What a policy asks of a drawing: the checks with something to answer, and how many checks it holds. */
export type Coverage = {
  /** How many checks the policy holds. */
  of: number
  /** The checks that raise a question here, each with its findings. */
  raised: { ruleId: string; question: string; why: string; suggestion?: string; findings: readonly Finding[] }[]
}

/** Checks the drawing against one policy. Nothing of it is kept in the diagram. */
export function coverageOf(model: Model, packs: readonly Packs[], policy: Policy): Coverage {
  // The policy runs under a name no active pack answers to, so that its findings are only ever its own.
  const runId = packs.some((pack) => pack.id === policy.id) ? `${policy.id} (policy)` : policy.id
  const findings = runRules(model, [...packs, asPack(policy, runId)]).filter((finding) => finding.packId === runId)
  const byRule = new Map<string, Finding[]>()
  for (const finding of findings) {
    const held = byRule.get(finding.ruleId) ?? []
    held.push(finding)
    byRule.set(finding.ruleId, held)
  }
  const raised = policy.rules.flatMap((rule) => {
    const held = byRule.get(rule.id) ?? []
    return held.length === 0
      ? []
      : [{ ruleId: rule.id, question: rule.question, why: rule.why, ...(rule.suggestion === undefined ? {} : { suggestion: rule.suggestion }), findings: held }]
  })
  return { of: policy.rules.length, raised }
}

/** The names of what a check is about, in the words of the drawing. */
export function aboutOf(model: Model, findings: readonly Finding[]): string {
  const names = findings.map((finding) => {
    const block = model.nodes.find((candidate) => candidate.id === finding.targetId)
    if (block) return block.name
    const connection = model.edges.find((candidate) => candidate.id === finding.targetId)
    if (connection) {
      const from = model.nodes.find((candidate) => candidate.id === connection.from)?.name ?? connection.from
      const to = model.nodes.find((candidate) => candidate.id === connection.to)?.name ?? connection.to
      return `${from} → ${to}`
    }
    return finding.targetId
  })
  return [...new Set(names)].join(', ')
}

/** Re-exported so the sheet can say where a target sits, as the review does. */
export type { Target }

/* ---- The reading of a condition, shared with the pack format ---- */

function text(value: unknown, where: string, errors: string[]): void {
  if (value === undefined) errors.push(`${where}: is missing`)
  else if (!isText(value)) errors.push(`${where}: must be text`)
}

/**
 * A copy of the pack format's condition check, for a policy's `when`. One that names a comparison
 * this app does not know is said, and refused.
 */
function checkCondition(value: unknown, where: string, errors: string[]): void {
  if (!isRecord(value)) {
    errors.push(`${where}: must be an object`)
    return
  }
  const combinators = (['all', 'any', 'not'] as const).filter((key) => key in value)
  if (combinators.length > 0) {
    if (combinators.length > 1 || Object.keys(value).length > combinators.length) errors.push(`${where}: must hold only one of "all", "any" or "not"`)
    if ('not' in value) checkCondition(value.not, `${where}.not`, errors)
    for (const key of ['all', 'any'] as const) {
      if (value[key] !== undefined && !Array.isArray(value[key])) errors.push(`${where}.${key}: must be a list of conditions`)
      else if (Array.isArray(value[key])) value[key].forEach((part: unknown, index: number) => checkCondition(part, `${where}.${key}[${index}]`, errors))
    }
    return
  }

  for (const key of Object.keys(value)) {
    if (!CONDITION_KEYS.includes(key)) errors.push(`${where}.${key}: is not a comparison this app knows`)
  }
  if (value.prop !== undefined) text(value.prop, `${where}.prop`, errors)
  if (value.prop === undefined && !['hasIncoming', 'hasOutgoing', 'from', 'to'].some((key) => key in value)) {
    errors.push(`${where}: must name a property ("prop") or ask about a connection`)
  }
  for (const key of ['in', 'includesAny'] as const) {
    if (value[key] !== undefined && !Array.isArray(value[key])) errors.push(`${where}.${key}: must be a list`)
  }
  for (const key of ['from', 'to'] as const) {
    if (value[key] !== undefined) checkCondition(value[key], `${where}.${key}`, errors)
  }
  for (const key of ['hasIncoming', 'hasOutgoing'] as const) {
    const filter = value[key]
    if (filter === undefined || filter === true) continue
    if (isRecord(filter)) checkCondition(filter, `${where}.${key}`, errors)
    else errors.push(`${where}.${key}: must be true, or a condition on the connection`)
  }
}

export type { Condition }
