import { policiesOf } from '../model/appliedPolicies.ts'
import type { Model } from '../model/types.ts'
import type { DetachedRecord } from '../rules/policyRecordStanding.ts'
import { namesOfTargets } from './targetName.ts'

/** Returns what a record was about: the policy, the question and the block or connection. Each has its name where the diagram still has it, and its id and "(removed)" where it does not. */
export function detachedRecordName(model: Model, { record, gone }: DetachedRecord): string {
  const policy = policiesOf(model).find((one) => one.id === record.policy)
  const question = policy?.rules.find((rule) => rule.id === record.check)?.question
  const said = (part: DetachedRecord['gone'][number], name: string) => (gone.includes(part) ? `${name} (removed)` : name)
  const target = gone.includes('target') ? record.target : namesOfTargets(model, [{ targetId: record.target }])[0]!
  return [said('policy', policy?.name ?? record.policy), said('check', question ?? record.check), said('target', target)].join(' · ')
}
