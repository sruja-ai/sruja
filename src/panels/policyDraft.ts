import { freshLinkText } from '../io/shareCrypto.ts'
import { idProblem } from '../model/appliedPolicies.ts'
import { isRecord, isText } from '../model/guards.ts'
import type { Condition } from '../rules/conditions.ts'
import { parsePolicy, type Policy } from '../rules/policyFormat.ts'
import { controlFields, controlProblems } from '../rules/policyControl.ts'
import type { CheckControl, ControlField } from '../rules/policyControl.ts'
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

/** The names of the six fields of a control, to tell them from whatever else a control holds. */
const controlFieldNames: ReadonlySet<string> = new Set(controlFields.map(([field]) => field))

/** Returns a value written where text belongs as text the editor can show: `4.2` for a number, JSON for a list. Empty for null or blank text. */
function textOfWritten(written: unknown): string {
  if (written === undefined || written === null) return ''
  const text = isText(written) ? written : JSON.stringify(written)
  return text.trim() === '' ? '' : text
}

/**
 * Returns the control the editor shows of one written in a file, with its six fields as text and whatever else it
 * holds unchanged, in the order of the file. Undefined when that is nothing. Nothing written wrong is dropped: it is
 * shown at its field, where `readDraft` says what is wrong with it. A control that is not an object is shown as its source.
 */
export function editableControlOf(control: unknown): CheckControl | undefined {
  const shown: Record<string, unknown> = {}
  for (const [key, written] of Object.entries(isRecord(control) ? control : { source: control })) {
    const value = controlFieldNames.has(key) ? textOfWritten(written) : written
    if (value !== '' || !controlFieldNames.has(key)) shown[key] = value
  }
  return Object.keys(shown).length === 0 ? undefined : (shown as CheckControl)
}

/** Returns the check with one field of its control set to `text`: a field left empty is left out, and so is a control with nothing left in it. Whatever else the control holds is kept as the draft has it, a date half written included. */
export function withControlField({ control: before, ...rest }: ConditionRule, field: ControlField, text: string): ConditionRule {
  const next: Record<string, unknown> = isRecord(before) ? { ...before } : {}
  if (text.trim() === '') delete next[field]
  else next[field] = text
  return { ...rest, ...(Object.keys(next).length === 0 ? {} : { control: next as CheckControl }) }
}

export function draftOf(id: string, policy?: Policy): PolicyDraft {
  if (!policy) return { schemaVersion: 1, id, name: '', version: '1.0.0', maintainer: '', description: '', rules: [newCheck()] }
  const rules = policy.rules.map((rule) => {
    const control = editableControlOf(rule.control)
    const { control: _written, ...rest } = rule
    return checkOf(control === undefined ? rest : { ...rule, control })
  })
  return { ...policy, id, rules }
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
  const read = { ...draft, rules }
  const result = parsePolicy(read)
  // Where a check comes from is checked here and where a file is imported, and never when a diagram is read: a
  // diagram keeps the policy it has, with the questions it asks.
  const wrongControl = controlProblems(read)
  if (!result.ok || wrongControl.length > 0) {
    for (const error of [...(result.ok ? [] : result.errors), ...wrongControl]) {
      const separator = error.indexOf(':')
      const key = error.slice(0, separator)
      problems[key] ??= error.slice(separator + 2)
    }
  }
  return { problems, policy: result.ok && wrongControl.length === 0 && !Object.keys(problems).length ? result.policy : undefined }
}

export function availableId(base: string, taken: ReadonlySet<string>): string {
  let id = base
  for (let index = 2; taken.has(id); index++) id = `${base}-${index}`
  return id
}
