import { takenIds, targetOf } from '../model/defaults.ts'
import { joinsLikeBlock, isGroup } from '../model/groups.ts'
import { withLinkedSystems } from '../model/linkedSystems.ts'
import { forget } from '../model/flowTargets.ts'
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
  return settingNames(item(open, row), item(saved, row), row.kind)
}

function settingNames(a: Item | undefined, b: Item | undefined, kind: Selection['kind']) {
  if (!a || !b || ('type' in a && 'type' in b && a.type !== b.type)) return []
  // Evidence from one route must never appear as confirmation of a different route.
  if ('from' in a && 'from' in b && (a.from !== b.from || a.to !== b.to)) return []
  const names = new Set([...Object.keys(a.props), ...Object.keys(b.props)])
  const changes = [...names].filter(key => Object.hasOwn(a.props, key) !== Object.hasOwn(b.props, key) ||
    !sameValue(a.props[key], b.props[key]) || !sameValue(a.evidence?.[key], b.evidence?.[key]))
  return changes.filter(key => kind !== 'connection' || key !== 'call' || !changes.includes('interaction'))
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

type Kind = Selection['kind']
const keyOf = (kind: Kind, id: string) => kind + ':' + id

/** Resolve dependencies against the original pair, before changing either side.
 * A setting selection is never promoted to an entire item without consent. */
function restoreSide(open: Model, saved: Model, side: keyof Pair, requests: readonly Selection[], required: Selection[]) {
  const rows = revisionDiff(open, saved).rows
  const available = new Map(rows.map(row => [keyOf(row.kind, row.id), row]))
  const scopes = new Map<string, Selection[]>()
  const originals = new Map(open.nodes.map(node => [node.id, node]))
  const blocks = new Map(saved.nodes.map(node => [node.id, node]))
  const edges = new Map(saved.edges.map(edge => [edge.id, edge]))
  const reserved = takenIds(open)
  const layers = new Set(open.layers?.map(layer => layer.id))
  const children = new Map<string, string[]>()
  const connections = new Map<string, string[]>()
  function index(table: Map<string, string[]>, id: string, ref: string) {
    const entries = table.get(id)
    if (entries) entries.push(ref)
    else table.set(id, [ref])
  }
  for (const node of open.nodes) if (node.parent) index(children, node.parent, node.id)
  for (const edge of open.edges) {
    index(connections, edge.from, edge.id)
    index(connections, edge.to, edge.id)
  }

  for (const selection of requests) {
    const key = keyOf(selection.kind, selection.id)
    if (!available.has(key)) throw new Error('This change is no longer available. Preview the revision again.')
    const list = scopes.get(key) ?? []
    if (list.some(entry => entry.setting === undefined || selection.setting === undefined || entry.setting === selection.setting)) {
      throw new Error('Choose the entire item or its individual settings once.')
    }
    list.push(selection)
    scopes.set(key, list)
  }

  const queue = rows.filter(row => scopes.has(keyOf(row.kind, row.id)))
  function include(kind: Kind, id: string) {
    const key = keyOf(kind, id)
    const row = available.get(key)
    if (!row) return // Missing dependencies are checked against the completed graph below.
    const existing = scopes.get(key)
    if (existing) {
      if (existing[0]!.setting !== undefined) throw new Error('A dependency requires the entire item. Review your setting selection.')
      return
    }
    scopes.set(key, [{ side, kind, id }])
    queue.push(row)
  }
  for (const { kind, id, change } of queue) {
    if (scopes.get(keyOf(kind, id))![0]!.setting !== undefined) continue
    if (change === 'added' && reserved.has(id)) throw new Error('Another item or record uses this ID. Review the whole revision.')
    if (kind === 'connection') {
      const edge = edges.get(id)
      if (edge) for (const endpoint of [edge.from, edge.to]) {
        const current = originals.get(endpoint)
        if (!current || !joinsLikeBlock(current)) include('block', endpoint)
      }
      continue
    }
    const node = blocks.get(id)
    const parent = node?.parent && originals.get(node.parent)
    if (node?.parent && (!parent || !isGroup(parent))) include('block', node.parent)
    if (node?.layer && !layers.has(node.layer)) throw new Error('The saved layer is missing. Restore both drawings instead.')
    if (!node || !joinsLikeBlock(node)) {
      for (const link of connections.get(id) ?? []) include('connection', link)
    }
    if (!node || !isGroup(node)) {
      for (const child of children.get(id) ?? []) include('block', child)
    }
  }

  const explicit = new Set(requests.map(row => keyOf(row.kind, row.id)))
  function whole(kind: Kind, id: string) {
    const chosen = scopes.get(keyOf(kind, id))
    return chosen !== undefined && chosen[0]!.setting === undefined
  }
  const result = { ...open, layout: { ...open.layout } }
  const routes = { ...open.edgeLayout }
  const removedNodes: string[] = []
  const removedEdges: string[] = []
  for (const { kind, id, change } of rows) {
    if (!whole(kind, id)) continue
    if (!explicit.has(keyOf(kind, id))) required.push({ side, kind, id })
    if (change === 'removed') (kind === 'block' ? removedNodes : removedEdges).push(id)
    if (kind === 'block') {
      if (change !== 'removed' && Object.hasOwn(saved.layout, id)) result.layout[id] = saved.layout[id]!
      else delete result.layout[id]
    } else if (change !== 'removed' && saved.edgeLayout && Object.hasOwn(saved.edgeLayout, id)) routes[id] = saved.edgeLayout[id]!
    else delete routes[id]
  }

  // Retain the order of existing items, append additions in historical order.
  // This permits rewiring and removal together without any intermediate cascade.
  function merge<T extends Item>(kind: Kind, current: T[], historical: Map<string, T>) {
    const kept = new Set<string>()
    const next: T[] = []
    for (const entry of current) {
      kept.add(entry.id)
      const chosen = scopes.get(keyOf(kind, entry.id))
      if (!chosen) {
        next.push(entry)
        continue
      }
      const source = historical.get(entry.id)
      if (chosen[0]!.setting === undefined) {
        if (source) next.push(source)
        continue
      }
      const names = settingNames(entry, source, kind)
      let updated = entry
      for (const pick of [...chosen].sort((a, b) => names.indexOf(a.setting!) - names.indexOf(b.setting!))) {
        if (!source || !names.includes(pick.setting!)) throw new Error('Choose a changed setting.')
        updated = setting(updated, source, pick)
      }
      next.push(updated)
    }
    for (const entry of historical.values()) if (!kept.has(entry.id) && whole(kind, entry.id)) next.push(entry)
    return next
  }

  result.nodes = merge('block', open.nodes, blocks)
  result.edges = merge('connection', open.edges, edges)
  if (Object.keys(routes).length) result.edgeLayout = routes
  else delete result.edgeLayout
  const next = withLinkedSystems(result, [...(open.linkedSystems ?? []).filter(link => !whole('block', link.block)),
    ...(saved.linkedSystems ?? []).filter(link => whole('block', link.block))])
  const rewired = open.edges.filter(link => {
    const source = edges.get(link.id)
    return source && whole('connection', link.id) && (source.from !== link.from || source.to !== link.to)
  }).map(link => link.id)
  validate(next, removedNodes, removedEdges, rewired)
  return next
}

function validate(model: Model, removedNodes: string[], removedEdges: string[], rewired: string[]) {
  // A surviving edge can keep its ID while changing route. A dismissal
  // or review on the old route must not follow it to the new endpoints.
  const refs = takenIds({ ...model, nodes: [], edges: [] })
  const affected = new Set([...removedNodes, ...removedEdges, ...rewired])
  if ([...affected].some(id => refs.has(id)) || !sameValue(model.flows, forget(model, removedNodes, [...removedEdges, ...rewired]).flows) ||
    model.comments?.some(comment => affected.has(comment.target) || affected.has(targetOf(comment.target)))) {
    throw new Error('A flow, comment or review record still refers to this item. Resolve it before removing or rewiring the item.')
  }
  const nodes = new Map(model.nodes.map(node => [node.id, node]))
  const checked = new Set<string>()
  for (const node of model.nodes) {
    const seen = new Set<string>()
    for (let cursor: ModelNode | undefined = node; cursor && !checked.has(cursor.id); cursor = cursor.parent ? nodes.get(cursor.parent) : undefined) {
      if (seen.has(cursor.id)) throw new Error('Restoring this group would create a circular hierarchy.')
      seen.add(cursor.id)
    }
    for (const id of seen) checked.add(id)
    if (node.parent && (!nodes.has(node.parent) || !isGroup(nodes.get(node.parent)!))) throw new Error('The saved parent group is missing.')
  }
  const endpoint = (id: string) => nodes.has(id) && joinsLikeBlock(nodes.get(id)!)
  for (const edge of model.edges) {
    if (edge.from === edge.to || !endpoint(edge.from) || !endpoint(edge.to)) throw new Error('A connection needs two valid endpoints.')
  }
}

export function planRestore(open: Pair, saved: Pair, selections: readonly Selection[]): { pair: Pair; required: Selection[] } {
  if (!selections.length || selections.some(row => row.side !== 'current' && row.side !== 'target')) {
    throw new Error('Choose at least one change from Current or Target.')
  }
  const pair: Pair = { current: open.current, target: open.target }
  const required: Selection[] = []
  for (const side of ['current', 'target'] as const) {
    const requests = selections.filter(row => row.side === side)
    if (requests.length) pair[side] = { ...open[side], model: restoreSide(open[side].model, saved[side].model, side, requests, required) }
  }
  return { pair, required }
}

/** The single-item API never applies an unapproved dependency. */
export function selectiveRestore(open: Pair, saved: Pair, selection: Selection): Pair {
  const { pair, required } = planRestore(open, saved, [selection])
  if (required.length) {
    if (selection.kind === 'connection') throw new Error('Restore both endpoint blocks before this connection.')
    if (required.some(row => row.kind === 'connection')) throw new Error('Remove the attached connections first or restore both drawings.')
    throw new Error('Restore the parent group or move its contents first.')
  }
  return pair
}
