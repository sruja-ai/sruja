import { applyPolicy, planPolicy, removePolicy } from '../model/appliedPolicies.ts'
import type { Model } from '../model/types.ts'
import type { Policy } from '../rules/policyFormat.ts'
import type { DiagramCore } from './store.ts'

/** The policies whose questions are part of a diagram's review. */
export type PoliciesSlice = {
  /** Adds a policy to the diagram, or replaces the version it has. One undo step. Returns why nothing changed, or null. */
  applyPolicy: (policy: Policy) => string | null
  /** Takes a policy out of the diagram. One undo step. */
  removePolicy: (id: string) => void
  /** Adds or removes evidence and decisions, by an edit of `policyRecordEdits.ts`. One undo step, and none when the edit returns the same diagram. */
  editPolicyRecords: (edit: (model: Model) => Model) => void
}

export function createPoliciesSlice(core: DiagramCore): PoliciesSlice {
  return {
    applyPolicy: (policy) => {
      const { model, packs } = core.state()
      const plan = planPolicy(model, policy, packs)
      if (plan.problem === null) core.commit(applyPolicy(model, plan))
      return plan.problem
    },
    removePolicy: (id) => core.change((model) => removePolicy(model, id)),
    editPolicyRecords: core.change,
  }
}
