import { takenIds } from '../model/defaults.ts'
import { canJoin, isGroup } from '../model/groups.ts'
import { withLinkedSystems } from '../model/linkedSystems.ts'
import { removeElements } from '../model/ops.ts'
import type { Model, ModelEdge, ModelNode } from '../model/types.ts'
import { sameValue } from './designDiff.ts'
import type { PlanBundle } from './planBundle.ts'
import { revisionDiff, type RevisionRow } from './revisionDiff.ts'

type Pair = Pick<PlanBundle, 'current' | 'target'>
type Item = ModelNode | ModelEdge
export type Selection = Pick<RevisionRow, 'kind' | 'id'> & {
  side: keyof Pair
  setting?: string
}

function item(model: Model, { kind, id }: Pick<Selection, 'kind' | 'id'>) {
  return (kind === 'block' ? model.nodes : model.edges).find(entry => entry.id === id)
}

// A connection's interaction and its derived call mode travel together.
function keys(kind: Selection['kind'], key: string) {
  return kind === 'connection' && (key === 'interaction' || key === 'call') ? ['interaction', 'call'] : [key]
}

export function changedSettings(open: Model, saved: Model, row: Pick<Selection, 'kind' | 'id'>) {
  const a = item(open, row)
  const b = item(saved, row)
  if (!a || !b || ('type' in a && 'type' in b && a.type !== b.type)) return []
  // Evidence from one route must never appear as confirmation of a different route.
  if ('from' in a && 'from' in b && (a.from !== b.from || a.to !== b.to)) return []
  const names = new Set([...Object.keys(a.props), ...Object.keys(b.props)])
  const changes = [...names].filter(key => Object.hasOwn(a.props, key) !== Object.hasOwn(b.props, key) ||
    !sameValue(a.props[key], b.props[key]) || !sameValue(a.evidence?.[key], b.evidence?.[key]))
  return changes.filter(key => row.kind !== 'connection' || key !== 'call' || !changes.includes('interaction'))
}

function copyKey<T>(open: Record<string, T>, saved: Record<string, T>, key: string) {
  const copy = { ...open }
  if (Object.hasOwn(saved, key)) return { ...copy, [key]: saved[key]! }
  delete copy[key]
  return copy
}

function setting<T extends Item>(open: T, saved: Item, selection: Selection) {
  const next = { ...open }
  for (const key of keys(selection.kind, selection.setting!)) {
    next.props = copyKey(next.props, saved.props, key)
    // Copy only the evidence for the exact historical value. No new confirmation.
    const evidence = copyKey(next.evidence ?? {}, saved.evidence ?? {}, key)
    if (Object.keys(evidence).length) next.evidence = evidence
    else delete next.evidence
  }
  return next
}

function replace<T extends Item>(items: T[], saved: T) {
  return items.some(entry => entry.id === saved.id)
    ? items.map(entry => entry.id === saved.id ? saved : entry)
    : [...items, saved]
}

function remove(model: Model, { id, kind }: Selection) {
  const block = kind === 'block'
  if (block && model.edges.some(edge => edge.from === id || edge.to === id)) {
    throw new Error('Remove the attached connections first or restore both drawings.')
  }
  if (block && model.nodes.some(node => node.parent === id)) throw new Error('Move the contents out of this group first.')
  const next = removeElements(model, block ? [id] : [], block ? [] : [id])
  if (takenIds(next).has(id) || !sameValue(model.flows, next.flows) || !sameValue(model.dismissed, next.dismissed) ||
    model.comments?.some(comment => comment.target === id || comment.target.endsWith(':' + id))) {
    throw new Error('A flow, comment or review record still refers to this item. Resolve it before removing the item.')
  }
  return next
}

function restoreItem(open: Model, saved: Model, selection: Selection): Model {
  const { kind, id } = selection
  const row = revisionDiff(open, saved).rows.find(change => change.kind === kind && change.id === id)
  if (!row) throw new Error('This change is no longer available. Preview the revision again.')
  if (selection.setting !== undefined) {
    if (!changedSettings(open, saved, selection).includes(selection.setting)) throw new Error('Choose a changed setting.')
    const source = item(saved, selection)!
    return kind === 'block'
      ? { ...open, nodes: open.nodes.map(node => node.id === id ? setting(node, source, selection) : node) }
      : { ...open, edges: open.edges.map(edge => edge.id === id ? setting(edge, source, selection) : edge) }
  }
  if (row.change === 'added' && takenIds(open).has(id)) throw new Error('Another item or record uses this ID. Review the whole revision.')
  if (row.change === 'removed') return remove(open, selection)
  if (kind === 'connection') {
    const edge = saved.edges.find(entry => entry.id === id)!
    if (!canJoin(open, edge.from, edge.to)) throw new Error('Restore both endpoint blocks before this connection.')
    const next = { ...open, edges: replace(open.edges, edge) }
    const layout = copyKey(open.edgeLayout ?? {}, saved.edgeLayout ?? {}, id)
    if (Object.keys(layout).length) next.edgeLayout = layout
    else delete next.edgeLayout
    return next
  }
  const node = saved.nodes.find(entry => entry.id === id)!
  if (node.parent && !open.nodes.some(entry => entry.id === node.parent && isGroup(entry))) {
    throw new Error('Restore the parent group first.')
  }
  if (node.layer && !open.layers?.some(layer => layer.id === node.layer)) throw new Error('The saved layer is missing. Restore both drawings instead.')
  const next = { ...open, nodes: replace(open.nodes, node), layout: copyKey(open.layout, saved.layout, id) }
  const parents = new Map(next.nodes.map(entry => [entry.id, entry]))
  const seen = new Set<string>()
  for (let parent = node.parent; parent; parent = parents.get(parent)?.parent) {
    if (seen.has(parent)) throw new Error('Restoring this group would create a circular hierarchy.')
    seen.add(parent)
  }
  if (!isGroup(node) && next.nodes.some(entry => entry.parent === id)) throw new Error('Move the contents out of this group first.')
  if (next.edges.some(edge => (edge.from === id || edge.to === id) && !canJoin(next, edge.from, edge.to))) {
    throw new Error('The saved block cannot keep the attached connections.')
  }
  return withLinkedSystems(next, [...(open.linkedSystems ?? []).filter(link => link.block !== id),
    ...(saved.linkedSystems ?? []).filter(link => link.block === id)])
}

/** The preview and the queued write use the same transformation of the pinned drawings. */
export function selectiveRestore(open: Pair, saved: Pair, selection: Selection): Pair {
  const { side } = selection
  const model = restoreItem(open[side].model, saved[side].model, selection)
  return { current: open.current, target: open.target, [side]: { ...open[side], model } }
}
