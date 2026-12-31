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

/** Normalized connection effect: a removed route and/or an added leg, so a retarget and remove+add behave identically. */
type AddedLeg = { index: number; from: string; to: string }
type RemovedLeg = { index: number; edgeId: string; from: string; to: string }

function normalizeConnections(base: Model, operations: readonly Record<string, unknown>[], structural: readonly boolean[]) {
  const added: AddedLeg[] = []
  const removed: RemovedLeg[] = []
  // Merge multiple `from`/`to` updates on the same connection id so a two-endpoint retarget yields its single final route.
  const retargets = new Map<string, { indices: number[]; from?: string; to?: string }>()
  for (let index = 0; index < operations.length; index++) {
    if (!structural[index]) continue
    const op = operations[index]!
    if (op.target !== 'connection') continue
    if (op.op === 'add' && isRecord(op.value) && typeof op.value.from === 'string' && typeof op.value.to === 'string') {
      added.push({ index, from: op.value.from, to: op.value.to })
    } else if (op.op === 'remove' && typeof op.id === 'string') {
      const existing = base.edges.find((edge) => edge.id === op.id)
      if (existing) removed.push({ index, edgeId: existing.id, from: existing.from, to: existing.to })
    } else if (op.op === 'update' && typeof op.id === 'string' && isRecord(op.changes)) {
      const entry = retargets.get(op.id) ?? { indices: [] }
      entry.indices.push(index)
      if (typeof op.changes.from === 'string') entry.from = op.changes.from
      if (typeof op.changes.to === 'string') entry.to = op.changes.to
      retargets.set(op.id, entry)
    }
  }
  for (const [edgeId, entry] of retargets) {
    const existing = base.edges.find((edge) => edge.id === edgeId)
    if (!existing) continue
    removed.push({ index: entry.indices[0]!, edgeId, from: existing.from, to: existing.to })
    added.push({ index: entry.indices[0]!, from: entry.from ?? existing.from, to: entry.to ?? existing.to })
  }
  return { added, removed, retargets }
}

/** Added legs lying on any directed path from `start` to `end` without leaving `end` or re-entering `start`. */
function legsBetween(added: readonly AddedLeg[], start: string, end: string): AddedLeg[] {
  if (start === end) return []
  const forwardAdj = new Map<string, AddedLeg[]>()
  const reverseAdj = new Map<string, AddedLeg[]>()
  for (const leg of added) {
    const out = forwardAdj.get(leg.from) ?? []
    out.push(leg)
    forwardAdj.set(leg.from, out)
    const inn = reverseAdj.get(leg.to) ?? []
    inn.push(leg)
    reverseAdj.set(leg.to, inn)
  }
  const forward = new Set<string>([start])
  const queue = [start]
  while (queue.length > 0) {
    const current = queue.pop()!
    if (current === end) continue
    for (const leg of forwardAdj.get(current) ?? []) {
      if (leg.to === start || forward.has(leg.to)) continue
      forward.add(leg.to)
      queue.push(leg.to)
    }
  }
  if (!forward.has(end)) return []
  const backward = new Set<string>([end])
  queue.push(end)
  while (queue.length > 0) {
    const current = queue.pop()!
    if (current === start) continue
    for (const leg of reverseAdj.get(current) ?? []) {
      if (leg.from === end || backward.has(leg.from)) continue
      backward.add(leg.from)
      queue.push(leg.from)
    }
  }
  return added.filter((leg) => forward.has(leg.from) && backward.has(leg.to))
}

/**
 * Groups structural operations by explicit dependencies, normalizing added and retargeted connections into the same
 * `{ removed, added }` representation so equivalent patches behave identically:
 * 1. An added or removed block groups with connection operations that reference that changed block.
 * 2. Multiple `from`/`to` updates on the same connection id stay in one group so a retarget cannot split, and any
 *    property changes (`props` / `removeProps`) on that retargeted connection move with it so old semantics are never left behind.
 * 3. A removed route (from `remove` or from the old side of a retarget) groups with the added/retargeted legs that lie
 *    on a directed replacement path between its endpoints (`from ⇝ to`) or, when it violates a bound decision in `base`,
 *    between the permitted service and violating caller in either direction (`serviceId ⇝ callerId` for event-driven
 *    alternatives or `callerId ⇝ serviceId` for request-response alternatives).
 * Unrelated additions (such as an extra `Reporting → Orders` leg extending past the destination) and unrelated removals
 * (such as the permitted database write or a call sharing a hub service) stay in their own separate groups.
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

  // Step 1: seed from added/removed blocks.
  for (let index = 0; index < plan.operations.length; index++) {
    if (!structural[index]) continue
    const blockId = changedBlockId(plan.operations[index]!)
    if (blockId === null) continue
    const first = firstByChangedBlock.get(blockId)
    if (first === undefined) firstByChangedBlock.set(blockId, index)
    else union(first, index)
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

  // Step 3: normalize added/retargeted/removed connections, keep both sides of each retarget together,
  // and keep property updates/removals on a retargeted connection with the retarget so old semantics are not preserved.
  const { added, removed, retargets } = normalizeConnections(plan.base, plan.operations, structural)
  for (const entry of retargets.values()) {
    for (let at = 1; at < entry.indices.length; at++) union(entry.indices[0]!, entry.indices[at]!)
  }
  const grouped = [...structural]
  for (let index = 0; index < plan.operations.length; index++) {
    const op = plan.operations[index]!
    if (op.op !== 'update' || op.target !== 'connection' || typeof op.id !== 'string') continue
    const entry = retargets.get(op.id)
    if (!entry || grouped[index]) continue
    const hasPropChange = (isRecord(op.changes) && 'props' in op.changes) || 'removeProps' in op
    if (!hasPropChange) continue
    grouped[index] = true
    union(entry.indices[0]!, index)
  }

  // Step 4: attach each removed route to the normalized legs on its directed replacement path.
  // For bound decision violations, accept both event-driven (`serviceId ⇝ callerId`) and request-response (`callerId ⇝ serviceId`) routes.
  const violationsByEdge = new Map(decisionCheckOf(plan.base).violations.map((v) => [v.edgeId, v]))
  for (const leg of removed) {
    const violation = violationsByEdge.get(leg.edgeId)
    const replacement = violation !== undefined
      ? [...legsBetween(added, violation.serviceId, violation.callerId), ...legsBetween(added, violation.callerId, violation.serviceId)]
      : legsBetween(added, leg.from, leg.to)
    for (const next of replacement) union(leg.index, next.index)
  }

  const items = plan.items.map((item, index) => (grouped[index] ? { ...item, group: `structural-${find(index)}` } : item))
  return { ...plan, items }
}
