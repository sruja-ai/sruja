import { DEFAULT_SIZE } from './defaults.ts'
import { translateSharedEdgeLayouts } from './edgeLayout.ts'
import { absoluteOf, boundsOf, rectOf } from './groups.ts'
import type { Rect } from './groups.ts'
import type { Model, ModelNode } from './types.ts'

/*
 * Lining blocks up, spreading them out, stacking them and locking them. Each one leaves a locked
 * block exactly where it is.
 */

export type Align = 'left' | 'centre' | 'right' | 'top' | 'middle' | 'bottom'
export type Spread = 'horizontal' | 'vertical'
/** Blocks are drawn in the order they are listed, so the last one in the list is in front. */
export type Order = 'forward' | 'front' | 'backward' | 'back'

/** Lines blocks up on one edge, or on one centre line, of the box that holds them all. */
export function alignBlocks(model: Model, ids: readonly string[], how: Align): Model {
  const chosen = movable(model, ids)
  const bounds = boundsOf(chosen.map((node) => rectOf(model, node.id)))
  if (chosen.length < 2 || !bounds) return model

  const layout = { ...model.layout }
  const deltas = new Map<string, { dx: number; dy: number }>()
  for (const node of chosen) {
    const rect = rectOf(model, node.id)
    const at = { x: rect.x, y: rect.y }
    if (how === 'left') at.x = bounds.x
    if (how === 'centre') at.x = bounds.x + (bounds.w - rect.w) / 2
    if (how === 'right') at.x = bounds.x + bounds.w - rect.w
    if (how === 'top') at.y = bounds.y
    if (how === 'middle') at.y = bounds.y + (bounds.h - rect.h) / 2
    if (how === 'bottom') at.y = bounds.y + bounds.h - rect.h
    deltas.set(node.id, { dx: at.x - rect.x, dy: at.y - rect.y })
    Object.assign(layout, { [node.id]: stored(model, node, at) })
  }
  return translateSharedEdgeLayouts({ ...model, layout }, withDescendantDeltas(model, deltas))
}

/** Spaces blocks evenly between the first and the last of them, keeping their order. */
export function distributeBlocks(model: Model, ids: readonly string[], how: Spread): Model {
  const chosen = movable(model, ids)
  if (chosen.length < 3) return model

  const across = how === 'horizontal'
  const line = (rect: Rect) => (across ? rect.x + rect.w / 2 : rect.y + rect.h / 2)
  // Sorted along the line, so the blocks keep their order and only the gaps change.
  const sorted = chosen.map((node) => ({ node, rect: rectOf(model, node.id) })).sort((a, b) => line(a.rect) - line(b.rect))
  const first = line(sorted[0]!.rect)
  const last = line(sorted.at(-1)!.rect)
  const step = (last - first) / (sorted.length - 1)

  const layout = { ...model.layout }
  const deltas = new Map<string, { dx: number; dy: number }>()
  for (const [index, { node, rect }] of sorted.entries()) {
    const prevX = rect.x
    const prevY = rect.y
    const centre = first + step * index
    if (across) rect.x = centre - rect.w / 2
    else rect.y = centre - rect.h / 2
    deltas.set(node.id, { dx: rect.x - prevX, dy: rect.y - prevY })
    Object.assign(layout, { [node.id]: stored(model, node, { x: rect.x, y: rect.y }) })
  }
  return translateSharedEdgeLayouts({ ...model, layout }, withDescendantDeltas(model, deltas))
}

/** Propagates each moved group's world delta to its descendants so internal edge waypoints move together. */
function withDescendantDeltas(model: Model, moved: ReadonlyMap<string, { dx: number; dy: number }>): Map<string, { dx: number; dy: number }> {
  const out = new Map(moved)
  const childrenByParent = new Map<string, string[]>()
  for (const node of model.nodes) {
    if (!node.parent) continue
    const list = childrenByParent.get(node.parent)
    if (list) list.push(node.id)
    else childrenByParent.set(node.parent, [node.id])
  }
  const queue = [...moved.keys()]
  while (queue.length > 0) {
    const parentId = queue.pop()!
    const delta = out.get(parentId)!
    const kids = childrenByParent.get(parentId)
    if (!kids) continue
    for (const kid of kids) {
      if (out.has(kid)) continue
      out.set(kid, delta)
      queue.push(kid)
    }
  }
  return out
}

/** Brings blocks in front of the others, sends them behind, or moves them one place. */
export function orderBlocks(model: Model, ids: readonly string[], where: Order): Model {
  const chosen = new Set(ids)
  const picked = model.nodes.filter((node) => chosen.has(node.id))
  const rest = model.nodes.filter((node) => !chosen.has(node.id))
  if (picked.length === 0) return model

  if (where === 'front') return same(model, [...rest, ...picked])
  if (where === 'back') return same(model, [...picked, ...rest])

  // Chosen blocks that come one after another move together, as one run.
  const runs: ModelNode[][] = []
  for (const node of model.nodes) {
    const previous = runs.at(-1)
    if (previous && chosen.has(node.id) && chosen.has(previous[0]!.id)) previous.push(node)
    else runs.push([node])
  }
  const isChosen = (run: ModelNode[] | undefined) => run !== undefined && chosen.has(run[0]!.id)
  if (where === 'forward') {
    for (let i = runs.length - 2; i >= 0; i--) {
      if (isChosen(runs[i]) && !isChosen(runs[i + 1])) swap(runs, i)
    }
  } else {
    for (let i = 1; i < runs.length; i++) {
      if (isChosen(runs[i]) && !isChosen(runs[i - 1])) swap(runs, i - 1)
    }
  }
  return same(model, runs.flat())
}

function swap(runs: ModelNode[][], i: number): void {
  ;[runs[i], runs[i + 1]] = [runs[i + 1]!, runs[i]!]
}

function same(model: Model, nodes: ModelNode[]): Model {
  // At the edge of the list nothing moves, and that is not a change.
  return nodes.every((node, index) => node === model.nodes[index]) ? model : { ...model, nodes }
}

/** Locks or unlocks blocks. A locked block is not moved by dragging or by the arrow keys. */
export function setLocked(model: Model, ids: readonly string[], locked: boolean): Model {
  const chosen = new Set(ids)
  if (model.nodes.every((node) => !chosen.has(node.id) || Boolean(node.locked) === locked)) return model
  return {
    ...model,
    nodes: model.nodes.map((node) => {
      if (!chosen.has(node.id)) return node
      // Unlocked is the usual state, so it is left out of the file rather than written as false.
      const { locked: _was, ...rest } = node
      return locked ? { ...rest, locked: true } : rest
    }),
  }
}

/** The blocks named that may be moved. */
function movable(model: Model, ids: readonly string[]): ModelNode[] {
  const chosen = new Set(ids)
  return model.nodes.filter((node) => chosen.has(node.id) && !node.locked)
}

/** The layout of a block placed at a point on the canvas, counting in the group it is inside. */
function stored(model: Model, node: ModelNode, at: { x: number; y: number }) {
  const origin = node.parent ? absoluteOf(model, node.parent) : { x: 0, y: 0 }
  const { w, h } = model.layout[node.id] ?? DEFAULT_SIZE
  return { x: at.x - origin.x, y: at.y - origin.y, w, h }
}
