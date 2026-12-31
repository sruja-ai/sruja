import { isRecord } from '../model/guards.ts'
import type { Model } from '../model/types.ts'
import type { ProposedChange } from './proposedChange.ts'

/** Whether an operation moves structure — adds, removes, or retargets a connection — rather than changing what a block or connection says or holds. */
export function isStructural(operation: Record<string, unknown>): boolean {
  if (operation.op === 'add' || operation.op === 'remove') return true
  if (operation.op !== 'update' || operation.target !== 'connection' || !isRecord(operation.changes)) return false
  return 'from' in operation.changes || 'to' in operation.changes
}

/** The block ids a structural operation touches: a block itself, or the endpoints a connection leaves, arrives at, or moves between. */
function touchedBlocks(base: Model, operation: Record<string, unknown>): string[] {
  if (operation.target === 'block') {
    const id = operation.op === 'add' && isRecord(operation.value) ? operation.value.id : operation.id
    return typeof id === 'string' ? [id] : []
  }
  if (operation.target !== 'connection') return []
  const ids = new Set<string>()
  const add = (value: unknown) => { if (typeof value === 'string') ids.add(value) }
  if (operation.op === 'add' && isRecord(operation.value)) {
    add(operation.value.from)
    add(operation.value.to)
  } else {
    const existing = base.edges.find((edge) => edge.id === operation.id)
    if (existing) {
      ids.add(existing.from)
      ids.add(existing.to)
    }
    if (operation.op === 'update' && isRecord(operation.changes)) {
      add(operation.changes.from)
      add(operation.changes.to)
    }
  }
  return [...ids]
}

/**
 * Groups dependent structural operations into separate connected components based on shared block ids.
 * Unrelated structural changes (such as adding a queue and removing a separate connection) stay in separate groups.
 */
export function withStructuralGroup(plan: ProposedChange): ProposedChange {
  const parent = plan.operations.map((_, index) => index)
  const find = (index: number): number => {
    let root = index
    while (parent[root] !== root) root = parent[root]!
    while (parent[index] !== root) {
      const next = parent[index]!
      parent[index] = root
      index = next
    }
    return root
  }
  const union = (a: number, b: number) => {
    const ra = find(a)
    const rb = find(b)
    if (ra === rb) return
    if (ra < rb) parent[rb] = ra
    else parent[ra] = rb
  }
  const firstByBlock = new Map<string, number>()
  const structural = plan.operations.map((operation) => isStructural(operation))
  for (let index = 0; index < plan.operations.length; index++) {
    if (!structural[index]) continue
    for (const blockId of touchedBlocks(plan.base, plan.operations[index]!)) {
      const first = firstByBlock.get(blockId)
      if (first === undefined) firstByBlock.set(blockId, index)
      else union(first, index)
    }
  }
  const items = plan.items.map((item, index) => (structural[index] ? { ...item, group: `structural-${find(index)}` } : item))
  return { ...plan, items }
}
