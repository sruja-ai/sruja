import type { PlanSnapshot } from '../io/targetHistory.ts'
import type { ImplementationItem } from './implementationProgress.ts'

export type PlanProgressConflict = { key: string; item: string; base: string; local: string; remote: string }
export type PlanProgressMerge =
  | { kind: 'revision' }
  | { kind: 'progress'; items: ImplementationItem[]; conflicts: PlanProgressConflict[] }

/** Merge reported statuses only within one comparison. Conflicting rows keep the draft value until the user chooses. */
export function mergePlanProgress(base: PlanSnapshot, local: readonly ImplementationItem[], remote: PlanSnapshot): PlanProgressMerge {
  if (base.current !== remote.current || base.target !== remote.target ||
    base.items.length !== remote.items.length || local.length !== remote.items.length) return { kind: 'revision' }

  const original = new Map(base.items.map(row => [row.key, row.status]))
  const draft = new Map(local.map(row => [row.key, row.status]))
  const items: ImplementationItem[] = []
  const conflicts: PlanProgressConflict[] = []
  for (const { key, item, status } of remote.items) {
    const before = original.get(key)
    const mine = draft.get(key)
    if (before === undefined || mine === undefined) return { kind: 'revision' }
    // With equal row counts, consuming each key once also rules out duplicates on any side.
    original.delete(key)
    if (mine !== before && status !== before && mine !== status) {
      conflicts.push({ key, item, base: before, local: mine, remote: status })
    }
    items.push({ key, item, status: mine === before ? status : mine })
  }
  return { kind: 'progress', items, conflicts }
}
