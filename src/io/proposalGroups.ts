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

/** The added or removed block id of a block structural operation, or null for any other operation. */
function changedBlockId(operation: Record<string, unknown>): string | null {
  if (operation.target !== 'block') return null
  const id = operation.op === 'add' && isRecord(operation.value) ? operation.value.id : operation.id
  return typeof id === 'string' ? id : null
}

/** Endpoints of an added or retargeted connection (for retarget, the new endpoint(s) plus the unchanged side). */
function resultingConnectionEnds(base: Model, operation: Record<string, unknown>): string[] {
  if (operation.target !== 'connection') return []
  const ids: string[] = []
  const add = (value: unknown) => { if (typeof value === 'string') ids.push(value) }
  if (operation.op === 'add' && isRecord(operation.value)) {
    add(operation.value.from)
    add(operation.value.to)
  } else if (operation.op === 'update' && isRecord(operation.changes)) {
    const existing = base.edges.find((edge) => edge.id === operation.id)
    add('from' in operation.changes ? operation.changes.from : existing?.from)
    add('to' in operation.changes ? operation.changes.to : existing?.to)
  }
  return ids
}

/**
 * Groups dependent structural operations without merging unrelated edits that merely share an existing hub block:
 * 1. Added/removed blocks form clusters with any connection operation referencing those changed blocks.
 * 2. A removed connection joins a changed-block cluster only when it is bypassed by it: either both of its ends
 *    are touched by the cluster (`A -> B` replaced by `A -> Q -> B`), or its source is touched by the cluster and
 *    its target is already reached directly in `base` by another block in the cluster (`Reporting -> Payments DB`
 *    replaced via `Payments -> Q -> Reporting` when `Payments -> Payments DB` exists).
 * Unrelated removals (such as `Orders -> Payments`) stay in their own separate group.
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
  const structural = plan.operations.map((operation) => isStructural(operation))
  const firstByChangedBlock = new Map<string, number>()

  // Step 1: seed clusters from added and removed blocks.
  for (let index = 0; index < plan.operations.length; index++) {
    if (!structural[index]) continue
    const blockId = changedBlockId(plan.operations[index]!)
    if (blockId !== null) {
      const first = firstByChangedBlock.get(blockId)
      if (first === undefined) firstByChangedBlock.set(blockId, index)
      else union(first, index)
    }
  }

  // Step 2: attach connection operations that reference any added or removed block.
  for (let index = 0; index < plan.operations.length; index++) {
    if (!structural[index]) continue
    const op = plan.operations[index]!
    if (op.target !== 'connection') continue
    for (const blockId of touchedBlocks(plan.base, op)) {
      const first = firstByChangedBlock.get(blockId)
      if (first !== undefined) union(first, index)
    }
  }

  // Snapshot the blocks touched by each changed-block cluster before attaching bypassed removals, so removals cannot chain.
  const clusterBlocks = new Map<number, Set<string>>()
  for (let index = 0; index < plan.operations.length; index++) {
    if (!structural[index]) continue
    const root = find(index)
    const op = plan.operations[index]!
    const blockId = changedBlockId(op)
    if (blockId === null && op.op === 'remove') continue
    const isClusterMember = blockId !== null || resultingConnectionEnds(plan.base, op).some((id) => firstByChangedBlock.has(id))
    if (!isClusterMember) continue
    const set = clusterBlocks.get(root) ?? new Set<string>()
    if (blockId !== null) set.add(blockId)
    for (const id of resultingConnectionEnds(plan.base, op)) set.add(id)
    clusterBlocks.set(root, set)
  }

  // Step 3: attach a removed connection to a cluster only when the cluster bypasses it.
  const callersOf = new Map<string, Set<string>>()
  for (const edge of plan.base.edges) {
    const callers = callersOf.get(edge.to) ?? new Set<string>()
    callers.add(edge.from)
    callersOf.set(edge.to, callers)
  }
  for (let index = 0; index < plan.operations.length; index++) {
    const op = plan.operations[index]!
    if (!structural[index] || op.op !== 'remove' || op.target !== 'connection') continue
    const existing = plan.base.edges.find((edge) => edge.id === op.id)
    if (!existing) continue
    for (const [root, blocks] of clusterBlocks) {
      if (blocks.has(existing.from) && blocks.has(existing.to)) {
        union(root, index)
        break
      }
      if (blocks.has(existing.from) && !blocks.has(existing.to)) {
        const targetCallers = callersOf.get(existing.to)
        if (targetCallers && [...targetCallers].some((caller) => caller !== existing.from && blocks.has(caller))) {
          union(root, index)
          break
        }
      }
    }
  }

  const items = plan.items.map((item, index) => (structural[index] ? { ...item, group: `structural-${find(index)}` } : item))
  return { ...plan, items }
}
