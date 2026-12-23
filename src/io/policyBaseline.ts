import { appliedPolicyPacks, cleanAppliedPolicies, isPolicyPack } from '../model/appliedPolicies.ts'
import { isRecord, isText } from '../model/guards.ts'
import { contentChecksum } from '../model/stableText.ts'
import type { Model } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import type { Policy } from '../rules/policyFormat.ts'
import type { ConditionRule } from '../rules/types.ts'
import { sameValue } from './compare.ts'

/*
 * What a review baseline keeps of the policies applied to a diagram. A whole policy can be long, and a baseline is
 * stored in the diagram as one text, which the command line and share links limit. So it keeps a checksum of each
 * policy, and its checks only while there is room for them.
 */

/** A policy as a baseline keeps it. Without `rules` there was no room for its checks. */
export type PolicyRecord = Pick<Policy, 'id' | 'name' | 'version' | 'turnsOff'> & {
  checksum: string
  rules?: Omit<ConditionRule, 'why' | 'suggestion' | 'ref'>[]
}

/** The most characters the checks of all policies may take in one baseline. */
const CHECKS_ROOM = 20_000
/** A name or version is only shown, so a very long one is cut. */
const LABEL_LENGTH = 200

const byId = (one: Policy, other: Policy): number => (one.id < other.id ? -1 : 1)

/** Returns what a baseline keeps of the policies. `room` is how many characters the baseline can still take. */
export function recordPolicies(policies: readonly Policy[], room: number): PolicyRecord[] {
  let left = Math.min(CHECKS_ROOM, room)
  return policies.toSorted(byId).map((policy) => {
    const record: PolicyRecord = { id: policy.id, name: policy.name.slice(0, LABEL_LENGTH), version: policy.version.slice(0, LABEL_LENGTH), checksum: contentChecksum(policy) }
    const checks = {
      rules: policy.rules.map(({ id, severity, appliesTo, when, question, inside, defaultOff }) => ({
        id, severity, appliesTo, question,
        ...(when === undefined ? {} : { when }),
        // These two decide whether the check is asked at all.
        ...(inside === undefined ? {} : { inside }),
        ...(defaultOff === undefined ? {} : { defaultOff }),
      })),
      ...(policy.turnsOff === undefined ? {} : { turnsOff: policy.turnsOff }),
    }
    const size = JSON.stringify(checks).length
    if (size > left) return record
    left -= size
    return { ...record, ...checks }
  })
}

/**
 * Reads the policies of a baseline. One that is the same in the diagram now is returned whole from there. One whose
 * checks were not kept is returned with no checks. Returns null when the text is not what this version writes.
 */
export function readRecordedPolicies(raw: unknown, now: readonly Policy[] = []): Policy[] | null {
  if (raw === undefined) return []
  if (!Array.isArray(raw)) return null
  const policies: Policy[] = []
  for (const record of raw as unknown[]) {
    if (!isRecord(record) || !isText(record.id) || !isText(record.name) || !isText(record.version) || !isText(record.checksum)) return null
    const same = now.find((policy) => policy.id === record.id && contentChecksum(policy) === record.checksum)
    const head = { schemaVersion: 1 as const, id: record.id, name: record.name, version: record.version, maintainer: '', description: '' }
    if (same !== undefined) policies.push(same)
    else if (record.rules === undefined) policies.push({ ...head, rules: [] })
    else {
      const rules = Array.isArray(record.rules) ? record.rules.map((rule: unknown) => (isRecord(rule) ? { ...rule, why: '' } : rule)) : record.rules
      const problems: string[] = []
      const read = cleanAppliedPolicies([{ ...head, rules, ...(record.turnsOff === undefined ? {} : { turnsOff: record.turnsOff }) }], problems)
      if (read === undefined || problems.length > 0) return null
      policies.push(...read)
    }
  }
  return policies
}

/**
 * Returns the packs to review each side of a comparison with: the same packs on both, and on each side its own
 * policies. A policy whose checks one side did not keep is left out of both, so its questions are not taken for new.
 */
export function packsOfEachSide(before: Model, after: Model, packs: readonly PackManifest[]): { before: PackManifest[]; after: PackManifest[] } {
  const shared = packs.filter((pack) => !isPolicyPack(pack))
  const unknown = new Set([...(before.policies ?? []), ...(after.policies ?? [])].filter((policy) => policy.rules.length === 0).map((policy) => policy.id))
  const packsOf = ({ policies = [] }: Model) => [...shared, ...appliedPolicyPacks(policies.filter((policy) => !unknown.has(policy.id)))]
  return { before: packsOf(before), after: packsOf(after) }
}

/** Returns a line for each policy applied, removed or changed between two drawings. */
export function policyChanges({ policies: before = [] }: Model, { policies: after = [] }: Model): string[] {
  const label = (policy: Policy) => `policy ${policy.name} ${policy.version}`
  const uncompared = (policy: Policy) => (policy.rules.length === 0 ? ', and its earlier questions were too long to keep' : '')
  const old = new Map(before.map((policy) => [policy.id, policy]))
  const kept = new Set(after.map((policy) => policy.id))
  return [
    ...after.toSorted(byId).flatMap((policy) => {
      const was = old.get(policy.id)
      if (was === undefined) return [`${label(policy)} applied`]
      if (sameValue(was, policy)) return []
      return [(was.version === policy.version ? `${label(policy)} changed under the same version` : `${label(policy)} applied in place of version ${was.version}`) + uncompared(was)]
    }),
    ...before.toSorted(byId).filter((policy) => !kept.has(policy.id)).map((policy) => `${label(policy)} removed${uncompared(policy)}`),
  ]
}
