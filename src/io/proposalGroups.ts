import { isRecord } from '../model/guards.ts'
import type { ProposedChange } from './proposedChange.ts'

/** Whether an operation moves structure — adds, removes, or retargets a connection — rather than changing what a block or connection says or holds. */
export function isStructural(operation: Record<string, unknown>): boolean {
  if (operation.op === 'add' || operation.op === 'remove') return true
  if (operation.op !== 'update' || operation.target !== 'connection' || !isRecord(operation.changes)) return false
  return 'from' in operation.changes || 'to' in operation.changes
}

/** The same plan with every item whose paired operation is structural carrying `group: 'structural'`, so a reroute is declined or accepted whole. */
export function withStructuralGroup(plan: ProposedChange): ProposedChange {
  const items = plan.items.map((item, index) => isStructural(plan.operations[index]!) ? { ...item, group: 'structural' } : item)
  return { ...plan, items }
}
