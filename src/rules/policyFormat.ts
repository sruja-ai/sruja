import { isRecord, isText } from '../model/guards.ts'
import { checkCondition } from '../packs/validate.ts'
import type { ConditionRule, Severity } from './types.ts'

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
  /** The ids of advisory questions of other packs that this policy turns off where it is applied. An invariant is never turned off. */
  turnsOff?: readonly string[]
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

  if (input.turnsOff !== undefined && !(Array.isArray(input.turnsOff) && input.turnsOff.every((id) => isText(id) && id.trim() !== ''))) {
    errors.push('turnsOff: must be a list of the ids of questions')
  }

  return errors.length === 0
    ? { ok: true, policy: { schemaVersion: 1, id: input.id as string, name: input.name as string, version: input.version as string, maintainer: input.maintainer as string, description: input.description as string, rules, ...(input.turnsOff === undefined ? {} : { turnsOff: input.turnsOff as string[] }) } }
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
  // Only a rule of the app can prove something. A check written by a team asks a question, and never blocks.
  if (value.kind !== undefined && value.kind !== 'advisory') errors.push(`${where}.kind: must be "advisory"`)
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

function text(value: unknown, where: string, errors: string[]): void {
  if (value === undefined) errors.push(`${where}: is missing`)
  else if (!isText(value)) errors.push(`${where}: must be text`)
}
