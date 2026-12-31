import { isRecord } from '../model/guards.ts'
import type { Model } from '../model/types.ts'
import { decisionCheckOf } from '../rules/decisionCheck.ts'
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

/**
 * Groups structural operations by explicit dependencies rather than inferred topology:
 * 1. An added or removed block groups with connection operations that reference that changed block.
 * 2. Multiple `from`/`to` updates on the same connection id stay in one group so a retarget cannot split.
 * 3. Added connections chained head-to-tail (`a.to === b.from`) form one added-path component, whether the
 *    intermediate block (such as an existing queue) is new or already in the diagram.
 * 4. A removed connection joins an added-path component only when that path explicitly replaces it: either
 *    both endpoints of the removed connection appear in the path, or the removed connection violates a bound
 *    decision in `base` and the path connects the permitted service and violating caller.
 * Unrelated removals (including a permitted write to the same database or a call sharing a hub service)
 * stay in their own separate group.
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
  const firstRetargetByEdge = new Map<string, number>()
  const addedEdges: { index: number; from: string; to: string }[] = []

  // Step 1: seed from added/removed blocks, keep both sides of a single connection retarget together, and collect added connections.
  for (let index = 0; index < plan.operations.length; index++) {
    if (!structural[index]) continue
    const op = plan.operations[index]!
    const blockId = changedBlockId(op)
    if (blockId !== null) {
      const first = firstByChangedBlock.get(blockId)
      if (first === undefined) firstByChangedBlock.set(blockId, index)
      else union(first, index)
    } else if (op.op === 'update' && op.target === 'connection' && typeof op.id === 'string') {
      const first = firstRetargetByEdge.get(op.id)
      if (first === undefined) firstRetargetByEdge.set(op.id, index)
      else union(first, index)
    } else if (op.op === 'add' && op.target === 'connection' && isRecord(op.value) && typeof op.value.from === 'string' && typeof op.value.to === 'string') {
      addedEdges.push({ index, from: op.value.from, to: op.value.to })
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

  // Step 3: chain added connections head-to-tail so a reroute through an existing queue stays one path.
  const addedFrom = new Map<string, number[]>()
  const addedTo = new Map<string, number[]>()
  for (const edge of addedEdges) {
    const outList = addedFrom.get(edge.from) ?? []
    outList.push(edge.index)
    addedFrom.set(edge.from, outList)
    const inList = addedTo.get(edge.to) ?? []
    inList.push(edge.index)
    addedTo.set(edge.to, inList)
  }
  for (const [nodeId, incoming] of addedTo) {
    const outgoing = addedFrom.get(nodeId)
    if (!outgoing) continue
    for (const inIndex of incoming) {
      for (const outIndex of outgoing) union(inIndex, outIndex)
    }
  }

  // Snapshot the blocks of each added-path component before attaching removed connections.
  const pathBlocks = new Map<number, Set<string>>()
  for (const edge of addedEdges) {
    const root = find(edge.index)
    const blocks = pathBlocks.get(root) ?? new Set<string>()
    blocks.add(edge.from)
    blocks.add(edge.to)
    pathBlocks.set(root, blocks)
  }

  // Step 4: attach a removed connection only when an added path directly bypasses it or replaces its bound decision violation.
  const violationsByEdge = new Map(decisionCheckOf(plan.base).violations.map((v) => [v.edgeId, v]))
  for (let index = 0; index < plan.operations.length; index++) {
    const op = plan.operations[index]!
    if (!structural[index] || op.op !== 'remove' || op.target !== 'connection') continue
    const existing = plan.base.edges.find((edge) => edge.id === op.id)
    if (!existing) continue
    const violation = violationsByEdge.get(existing.id)
    for (const [root, blocks] of pathBlocks) {
      const bypassesDirect = blocks.has(existing.from) && blocks.has(existing.to)
      const replacesViolation = violation !== undefined && blocks.has(violation.serviceId) && blocks.has(violation.callerId)
      if (bypassesDirect || replacesViolation) {
        union(root, index)
        break
      }
    }
  }

  const items = plan.items.map((item, index) => (structural[index] ? { ...item, group: `structural-${find(index)}` } : item))
  return { ...plan, items }
}
