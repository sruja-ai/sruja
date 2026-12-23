import type { PackManifest } from '../packs/types.ts'
import { parsePolicy } from '../rules/policyFormat.ts'
import type { Policy } from '../rules/policyFormat.ts'
import type { ConditionRule } from '../rules/types.ts'
import { stableText } from './stableText.ts'
import type { Model } from './types.ts'

/** The most policies one diagram may have applied. */
export const APPLIED_POLICY_LIMIT = 10

/** The ids a policy and its checks may have where they are applied: they become part of the key a dismissed question is saved under. */
const APPLICABLE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/

/** Returns why a policy or check with this id cannot be part of a diagram's review, or null when it can. */
export const idProblem = (id: string): string | null =>
  APPLICABLE_ID.test(id) ? null : `The id "${id}" may hold only letters, digits, dots, dashes and underscores, 100 at most.`

/** The id of the pack an applied policy runs as. A bundled pack id has no slash, so the two never clash. */
const POLICY_PACK_PREFIX = 'policy/'
export const policyPackId = (policyId: string): string => `${POLICY_PACK_PREFIX}${policyId}`

/** Whether a pack is a policy applied to the diagram. Its name ends with its version. */
export const isPolicyPack = (pack: Pick<PackManifest, 'id'>): boolean => pack.id.startsWith(POLICY_PACK_PREFIX)

const NONE: readonly Policy[] = []
const readableOf = new WeakMap<readonly Policy[], readonly Policy[]>()

/** Returns the policies of a diagram that read. One kept in this browser by an older version was stored without checking them, so read them only through this. The same diagram gives the same list. */
export function policiesOf({ policies }: Pick<Model, 'policies'>): readonly Policy[] {
  if (!Array.isArray(policies)) return NONE
  const known = readableOf.get(policies)
  if (known !== undefined) return known
  const readable = cleanAppliedPolicies(policies, []) ?? []
  readableOf.set(policies, readable)
  return readable
}

/** Returns a pack for each policy applied to a diagram, so its questions are asked with those of every other pack. One that does not read is left out. */
export function appliedPolicyPacks(policies: readonly Policy[] | undefined): PackManifest[] {
  return policiesOf({ policies: policies as Policy[] | undefined }).map((policy) => ({
    id: policyPackId(policy.id),
    name: `${policy.name} ${policy.version}`,
    version: policy.version,
    author: policy.maintainer,
    description: policy.description,
    requires: ['core'],
    notice: 'Your team’s policy: design questions only. They never block a check.',
    // A rule id has to be unique across the active packs, and two teams may use the same one. No bundled rule id has a slash.
    rules: policy.rules.map((rule) => ({ ...rule, id: `${policy.id}/${rule.id}` })),
    ...(policy.turnsOff === undefined ? {} : { turnsOff: policy.turnsOff }),
  }))
}

/** Returns why a policy cannot be applied to a diagram, or null when it can. */
function applicationProblem(policy: Policy): string | null {
  return [policy.id, ...policy.rules.map((rule) => rule.id)].map(idProblem).find((problem) => problem !== null) ?? null
}

/** Returns the policies of a diagram file that read, or undefined when there are none. Each one left out adds a warning. */
export function cleanAppliedPolicies(raw: unknown, warnings: string[]): Policy[] | undefined {
  if (raw === undefined) return undefined
  if (!Array.isArray(raw)) {
    warnings.push('policies: must be a list, so it is left out')
    return undefined
  }
  const kept: Policy[] = []
  raw.forEach((entry: unknown, at) => {
    const read = parsePolicy(entry)
    const problem = !read.ok
      ? read.errors.join('; ')
      : applicationProblem(read.policy) ??
        (kept.some((policy) => policy.id === read.policy.id) ? `"${read.policy.id}" is already applied` : kept.length >= APPLIED_POLICY_LIMIT ? `a diagram has ${APPLIED_POLICY_LIMIT} policies at most` : null)
    if (problem !== null) warnings.push(`policies[${at}]: ${problem}, so it is left out`)
    else if (read.ok) kept.push(read.policy)
  })
  return kept.length > 0 ? kept : undefined
}

/** Returns a diagram from storage without the policies that do not read. Each one left out adds a warning. Returns the same model when all of them read. */
export function withReadablePolicies(model: Model, warnings: string[] = []): Model {
  if (model.policies === undefined) return model
  const problems: string[] = []
  const kept = cleanAppliedPolicies(model.policies, problems)
  if (problems.length === 0) return model
  warnings.push(...problems)
  return { ...model, policies: kept }
}

/** What applying a policy to a diagram does. */
export type PolicyPlan = {
  policy: Policy
  /** The version the diagram has now, when it has this policy. */
  versionHere?: string
  /** The preview, line by line. */
  lines: string[]
  /** Why the policy cannot be applied, or null when it can. */
  problem: string | null
  /** Whether the diagram already has exactly this policy. */
  upToDate: boolean
}

/** Returns what applying a policy would do. `packs` are the packs the diagram uses. The diagram is not changed. */
export function planPolicy(model: Model, policy: Policy, packs: readonly PackManifest[]): PolicyPlan {
  const applied = policiesOf(model)
  const existing = applied.find((one) => one.id === policy.id)
  const upToDate = existing !== undefined && stableText(existing) === stableText(policy)
  const problem = applicationProblem(policy) ?? (existing === undefined && applied.length >= APPLIED_POLICY_LIMIT ? `This diagram has ${APPLIED_POLICY_LIMIT} policies, which is the most it can have. Remove one first.` : null)
  const lines = [
    ...(existing && !upToDate ? [existing.version === policy.version ? `This diagram has other content under the same version, ${policy.version}.` : `This diagram has version ${existing.version}. The file is version ${policy.version}.`] : []),
    ...(upToDate ? ['This diagram already has this policy.'] : [...checkLines(existing?.rules ?? [], policy.rules), ...turnedOffLines(existing?.turnsOff ?? [], policy.turnsOff ?? [], new Set(applied.flatMap((one) => (one.id === policy.id ? [] : one.turnsOff ?? []))), packs)]),
  ]
  return { policy, ...(existing ? { versionHere: existing.version } : {}), lines, problem, upToDate }
}

function checkLines(before: readonly ConditionRule[], after: readonly ConditionRule[]): string[] {
  const had = new Map(before.map((rule) => [rule.id, rule]))
  const has = new Set(after.map((rule) => rule.id))
  return [
    ...after.flatMap((rule) => {
      const old = had.get(rule.id)
      if (old === undefined) return [`New check: ${rule.question}`]
      return stableText(old) === stableText(rule) ? [] : [`Changed check: ${rule.question}`]
    }),
    ...before.filter((rule) => !has.has(rule.id)).map((rule) => `Removed check: ${rule.question}`),
  ]
}

/** `others` are the ids that the other policies of the diagram turn off, which stay off whatever this one says. */
function turnedOffLines(before: readonly string[], after: readonly string[], others: ReadonlySet<string>, packs: readonly PackManifest[]): string[] {
  const rules = new Map(packs.flatMap((pack) => pack.rules ?? []).map((rule) => [rule.id, rule]))
  const named = (id: string) => rules.get(id)?.question ?? id
  // Such a rule can also raise questions that do not block, and those are turned off.
  const provesToo = (id: string) => (rules.get(id)?.kind === 'invariant' ? ' It is still raised where it blocks.' : '')
  const stillOff = (id: string) => `Not asked either way: ${named(id)} Another policy turns it off.`
  return [
    ...after.filter((id) => !before.includes(id)).map((id) => (others.has(id) ? stillOff(id) : rules.has(id) ? `No longer asked: ${named(id)}${provesToo(id)}` : `Turns off "${id}", which no active pack asks`)),
    ...before.filter((id) => !after.includes(id)).map((id) => (others.has(id) ? stillOff(id) : `Asked again: ${named(id)}`)),
  ]
}

/** Returns each question of the active packs that policies turn off, with the names of those policies. `blocks` is whether the rule is still raised where it blocks. */
export function turnedOffQuestions(packs: readonly PackManifest[]): { ruleId: string; question: string; policies: string[]; blocks: boolean }[] {
  return packs.flatMap((pack) => pack.rules ?? []).flatMap((rule) => {
    const policies = packs.filter((pack) => pack.turnsOff?.includes(rule.id)).map((pack) => pack.name)
    return policies.length === 0 ? [] : [{ ruleId: rule.id, question: rule.question, policies: [...new Set(policies)], blocks: rule.kind === 'invariant' }]
  })
}

/** Applies the policy of a plan, in place of the version the diagram has. Returns the same model when there is nothing to change or the plan has a problem. */
export function applyPolicy(model: Model, { policy, problem, upToDate }: PolicyPlan): Model {
  if (problem !== null || upToDate) return model
  const applied = policiesOf(model)
  const known = applied.some((one) => one.id === policy.id)
  return { ...model, policies: known ? applied.map((one) => (one.id === policy.id ? policy : one)) : [...applied, policy] }
}

/** Removes a policy from a diagram. Returns the same model when it is not applied. */
export function removePolicy(model: Model, id: string): Model {
  const { policies: _all, ...rest } = model
  const policies = policiesOf(model)
  const kept = policies.filter((policy) => policy.id !== id)
  if (kept.length === policies.length) return model
  return kept.length > 0 ? { ...rest, policies: kept } : rest
}
