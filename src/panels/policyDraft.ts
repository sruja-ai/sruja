import { freshLinkText } from '../io/shareCrypto.ts'
import { idProblem } from '../model/appliedPolicies.ts'
import type { Condition } from '../rules/conditions.ts'
import { parsePolicy, type Policy } from '../rules/policyFormat.ts'
import type { ConditionRule } from '../rules/types.ts'

export const comparisons = {
  isEmpty: 'Is empty', isSet: 'Is set', eq: 'Equals', ne: 'Does not equal',
  gt: 'Greater than', gte: 'At least', lt: 'Less than', lte: 'At most',
}
export type Operator = keyof typeof comparisons
export type Part = { prop: string; operator: Operator; value: string; type: 'boolean' | 'number' | 'text' }
export type CheckDraft = {
  rule: ConditionRule
  mode: 'always' | 'single' | 'all' | 'any' | 'kept'
  parts: Part[]
}
export type PolicyDraft = Omit<Policy, 'rules'> & { rules: CheckDraft[] }
export type Problems = Record<string, string>

export function newPart(): Part {
  return { prop: '', operator: 'isEmpty', type: 'boolean', value: 'true' }
}

/** Returns an empty check. Its id was never used: a diagram keeps a dismissed question under the id, also after the check is removed. */
export function newCheck(): CheckDraft {
  return { rule: { id: `check-${freshLinkText(6)}`, question: '', why: '', severity: 'warn', appliesTo: ['node'] }, mode: 'always', parts: [] }
}

function partOf(condition: Condition): Part | undefined {
  if (!('prop' in condition) || !condition.prop || Object.keys(condition).length !== 2) return
  const operator = (Object.keys(comparisons) as Operator[]).find((key) => key in condition)
  if (!operator) return
  const value = condition[operator]
  if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') return
  if ((operator === 'isEmpty' || operator === 'isSet') && typeof value !== 'boolean') return
  return { prop: condition.prop, operator, type: typeof value === 'boolean' ? 'boolean' : typeof value === 'number' ? 'number' : 'text', value: String(value) }
}

function checkOf(rule: ConditionRule): CheckDraft {
  const { when } = rule
  if (!when) return { rule, mode: 'always', parts: [] }
  const mode = 'all' in when ? 'all' : 'any' in when ? 'any' : 'single'
  const parts = ('all' in when ? when.all : 'any' in when ? when.any : [when]).map(partOf)
  if (parts.length && parts.every((part) => part !== undefined)) return { rule, mode, parts }
  return { rule, mode: 'kept', parts: [] }
}

export function draftOf(id: string, policy?: Policy): PolicyDraft {
  return policy ? { ...policy, id, rules: policy.rules.map(checkOf) } : {
    schemaVersion: 1, id, name: '', version: '1.0.0', maintainer: '', description: '', rules: [newCheck()],
  }
}

function ruleOf({ rule, mode, parts }: CheckDraft, base: string, problems: Problems): ConditionRule {
  if (mode === 'kept') return rule
  const { when: _original, ...rest } = rule
  if (mode === 'always') return rest
  const conditions = parts.map(({ prop, operator, type, value }, index) => {
    const path = `${base}.part${index}`
    if (!prop.trim()) problems[`${path}.prop`] = 'Choose a property.'
    if (type === 'number' && (!value.trim() || !Number.isFinite(Number(value)))) problems[`${path}.value`] = 'Enter a number.'
    return { prop, [operator]: type === 'number' ? Number(value) : type === 'boolean' ? value === 'true' : value }
  })
  const when = mode === 'single' ? conditions[0] : mode === 'all' ? { all: conditions } : { any: conditions }
  return { ...rest, when }
}

/** Keep the file reader authoritative. It accepts blank strings, but a new question needs words to display. */
export function readDraft(draft: PolicyDraft, reserved: readonly Policy[]) {
  const problems: Problems = {}
  if (!draft.name.trim()) problems.name = 'Name this policy.'
  if (!draft.version.trim()) problems.version = 'Give this policy a version.'
  // The file reader accepts more ids than a diagram does. Said here, at the field, and not when the policy is added.
  const wrongId = draft.id.trim() === '' ? 'Give this policy an ID.' : idProblem(draft.id)
  if (wrongId) problems.id = wrongId
  const bundled = reserved.find((policy) => policy.id === draft.id)
  if (bundled) problems.id = `This ID belongs to the built-in policy “${bundled.name}”. Choose another ID.`
  const rules = draft.rules.map((check, index) => {
    const base = `rules[${index}]`
    if (!check.rule.question.trim()) problems[`${base}.question`] = 'Write a question.'
    if (!check.rule.why.trim()) problems[`${base}.why`] = 'Explain why you ask this question.'
    const wrongCheckId = check.rule.id.trim() === '' ? 'Give this check an ID.' : idProblem(check.rule.id)
    if (wrongCheckId) problems[`${base}.id`] = wrongCheckId
    return ruleOf(check, base, problems)
  })
  const result = parsePolicy({ ...draft, rules })
  if (!result.ok) {
    for (const error of result.errors) {
      const separator = error.indexOf(':')
      const key = error.slice(0, separator)
      problems[key] ??= error.slice(separator + 2)
    }
  }
  return { problems, policy: result.ok && !Object.keys(problems).length ? result.policy : undefined }
}

export function availableId(base: string, taken: ReadonlySet<string>): string {
  let id = base
  for (let index = 2; taken.has(id); index++) id = `${base}-${index}`
  return id
}
