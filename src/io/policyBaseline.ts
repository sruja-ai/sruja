import { cleanAppliedPolicies, isPolicyPack, appliedPolicyPacks, policiesOf, policyPackId } from '../model/appliedPolicies.ts'
import { isRecord, isText } from '../model/guards.ts'
import { contentChecksum } from '../model/stableText.ts'
import type { Model } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import type { Policy } from '../rules/policyFormat.ts'
import type { ConditionRule } from '../rules/types.ts'

/*
 * What a review baseline keeps of the policies applied to a diagram. A whole policy can be long, and a baseline is
 * stored in the diagram as one text, which the command line and share links limit. So it keeps a checksum of each
 * policy, which tells whether it changed, and its checks only while there is room for them.
 */

/** A policy as a baseline keeps it. Without `rules` there was no room for its checks. */
export type PolicyRecord = Pick<Policy, 'id' | 'name' | 'version' | 'turnsOff'> & {
  checksum: string
  rules?: Omit<ConditionRule, 'why' | 'suggestion' | 'ref'>[]
}

/** The policies of a baseline: a record of each or, where even those do not fit, one checksum of them all. */
export type KeptPolicies = PolicyRecord[] | string

/**
 * A diagram read back from a baseline. `policies` are the ones to review it with, and `keptPolicies` what was applied
 * then. `unknownPolicies` are the ids of those whose questions then are not known, so they are not compared.
 */
export type BaselineModel = Model & { keptPolicies?: KeptPolicies; unknownPolicies?: string[] }

/** How long a baseline may get with its policies: what the command line takes in one text. */
const BASELINE_LIMIT = 100_000
/** What the name of the field takes. */
const FIELD_LENGTH = ',"policies":'.length
/** Room for one checksum in quotes. */
const CHECKSUM_ROOM = 24

/** The most characters the checks of all policies may take in one baseline. */
const CHECKS_ROOM = 20_000
/** A name or version is only shown, so a very long one is cut. */
const LABEL_LENGTH = 200

/** What `contentChecksum` returns. */
const CHECKSUM = /^[0-9a-f]{8}-\d+$/

const sorted = (model: Model): Policy[] => policiesOf(model).toSorted((one, other) => (one.id < other.id ? -1 : 1))

const recordOf = (policy: Policy): PolicyRecord => ({
  id: policy.id,
  name: policy.name.slice(0, LABEL_LENGTH),
  version: policy.version.slice(0, LABEL_LENGTH),
  checksum: contentChecksum(policy),
})

/** Whether a baseline of this length without policies has no room for a checksum. One already over the limit gets it all the same. */
const lacksRoom = (length: number): boolean => length <= BASELINE_LIMIT && length > BASELINE_LIMIT - FIELD_LENGTH - CHECKSUM_ROOM

/** Returns what a baseline of `length` characters keeps of the policies of a diagram, or undefined when there are none or nothing fits. */
export function keepPolicies(model: Model, length: number): KeptPolicies | undefined {
  const policies = sorted(model)
  if (policies.length === 0 || lacksRoom(length)) return undefined
  const records = policies.map(recordOf)
  let left = BASELINE_LIMIT - FIELD_LENGTH - length - JSON.stringify(records).length
  if (left < 0) return contentChecksum(policies)
  left = Math.min(left, CHECKS_ROOM)
  return records.map((record, at) => {
    const checks = checksOf(policies[at]!)
    const size = JSON.stringify(checks).length
    if (size > left) return record
    left -= size
    return { ...record, ...checks }
  })
}

const checksOf = ({ rules, turnsOff }: Policy): Pick<PolicyRecord, 'rules' | 'turnsOff'> => ({
  rules: rules.map(({ id, severity, appliesTo, when, question, inside, defaultOff }) => ({
    id, severity, appliesTo, question,
    ...(when === undefined ? {} : { when }),
    // These two decide whether the check is asked at all.
    ...(inside === undefined ? {} : { inside }),
    ...(defaultOff === undefined ? {} : { defaultOff }),
  })),
  ...(turnsOff === undefined ? {} : { turnsOff }),
})

/**
 * Reads the policies of a baseline: what was kept, and the policies to review the baseline with. One that has not
 * changed is taken from `live`, and so is one whose checks were not kept, so that both sides turn off the same
 * questions. `length` is that of the whole baseline. Returns null when the text is not what this version writes.
 */
export function readKeptPolicies(raw: unknown, live: Model | undefined, length: number): Pick<BaselineModel, 'policies' | 'keptPolicies' | 'unknownPolicies'> | null {
  const now = live === undefined ? [] : sorted(live)
  const allUnknown = { policies: now, unknownPolicies: now.map((policy) => policy.id) }
  if (raw === undefined) return now.length > 0 && lacksRoom(length) ? allUnknown : {}
  if (isText(raw) && CHECKSUM.test(raw)) return { keptPolicies: raw, ...(raw === contentChecksum(now) ? { policies: now } : allUnknown) }
  if (!Array.isArray(raw)) return null
  const keptPolicies: PolicyRecord[] = []
  const policies: Policy[] = []
  const unknownPolicies: string[] = []
  for (const record of raw as unknown[]) {
    if (!isRecord(record) || !isText(record.id) || !isText(record.name) || !isText(record.version) || !isText(record.checksum)) return null
    keptPolicies.push(record as PolicyRecord)
    const current = now.find((policy) => policy.id === record.id)
    const isUnchanged = current !== undefined && contentChecksum(current) === record.checksum
    if (record.rules === undefined && !isUnchanged) unknownPolicies.push(record.id)
    if (current !== undefined && (record.rules === undefined || isUnchanged)) policies.push(current)
    else if (record.rules !== undefined) {
      const earlier = policyFrom(record)
      if (earlier === null) return null
      policies.push(earlier)
    }
  }
  return { keptPolicies, unknownPolicies, ...(policies.length > 0 ? { policies } : {}) }
}

/** Returns a policy that asks what the recorded one asked, without the words a baseline does not keep. */
function policyFrom({ id, name, version, rules, turnsOff }: Record<string, unknown>): Policy | null {
  const problems: string[] = []
  const policy = {
    schemaVersion: 1, id, name, version, maintainer: '', description: '',
    rules: Array.isArray(rules) ? rules.map((rule: unknown) => (isRecord(rule) ? { ...rule, why: '' } : rule)) : rules,
    ...(turnsOff === undefined ? {} : { turnsOff }),
  }
  const read = cleanAppliedPolicies([policy], problems)
  return problems.length === 0 ? read?.[0] ?? null : null
}

/**
 * Returns the packs to review each side of a comparison with: the same packs on both, and on each side its own policies.
 * A policy whose earlier questions are not known asks nothing on either side, so none of them is called new or answered.
 */
export function packsOfEachSide(before: BaselineModel, after: Model, packs: readonly PackManifest[]): { before: PackManifest[]; after: PackManifest[] } {
  const shared = packs.filter((pack) => !isPolicyPack(pack))
  const unknown = new Set((before.unknownPolicies ?? []).map(policyPackId))
  const packsOf = (model: Model) => [...shared, ...appliedPolicyPacks(model.policies).map((pack) => (unknown.has(pack.id) ? { ...pack, rules: [] } : pack))]
  return { before: packsOf(before), after: packsOf(after) }
}

/** Returns a line for each policy applied, removed or changed between two drawings. */
export function policyChanges(before: BaselineModel, after: Model, reverse = false): string[] {
  const now = sorted(after)
  if (isText(before.keptPolicies)) {
    return before.keptPolicies === contentChecksum(now) ? [] : ['the policies changed, and the review had no room to keep which ones it was made with']
  }
  const label = ({ name, version }: PolicyRecord) => `policy ${name} ${version}`
  const then = before.keptPolicies ?? sorted(before).map((policy) => ({ ...recordOf(policy), ...checksOf(policy) }))
  const full = now.map(recordOf)
  const [from, to] = reverse ? [full, then] : [then, full]
  const old = new Map(from.map((record) => [record.id, record]))
  const has = new Set(to.map((record) => record.id))
  const uncompared = (record: PolicyRecord) => (record.rules === undefined ? ', and its earlier questions were too long to keep' : '')
  return [
    ...to.flatMap((record) => {
      const was = old.get(record.id)
      if (was === undefined) return [`${label(record)} applied`]
      if (was.checksum === record.checksum) return []
      return [(was.version === record.version ? `${label(record)} changed under the same version` : `${label(record)} applied in place of version ${was.version}`) + (reverse ? uncompared(record) : uncompared(was))]
    }),
    ...from.filter((record) => !has.has(record.id)).map((record) => `${label(record)} removed${reverse ? '' : uncompared(record)}`),
  ]
}
