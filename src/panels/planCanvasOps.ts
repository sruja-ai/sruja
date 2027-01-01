import { planIds } from '../io/planReferences.ts'
import { freshId } from '../model/defaults.ts'
import { dropNode, parentsFirst } from '../model/groups.ts'
import { moveBlocks, removeElements, resizeBlock, type Move, type Point } from '../model/ops.ts'
import type { Model } from '../model/types.ts'
import { appendPlanBlock, connectPlanBlocks } from './planDrawingChanges.ts'

export function canvasAdd(model: Model, other: Model, type: string, point: Point) {
  const added = appendPlanBlock(model, type, other)
  return { id: added.id, model: dropNode(added.model, added.id, point) }
}

/** React Flow reports world positions here. Convert the whole gesture to group-relative
 * coordinates before moving, so selected parents and children only travel once. */
export function canvasMove(model: Model, moves: readonly Move[], settle = true): Model {
  const wanted = new Map(moves.filter(move => Number.isFinite(move.x) && Number.isFinite(move.y)).map(move => [move.id, move]))
  const origins = new Map<string, Point>()
  const relative: Move[] = []
  const drops: Move[] = []
  for (const { id, parent, locked } of parentsFirst(model.nodes)) {
    const origin = (parent ? origins.get(parent) : undefined) ?? { x: 0, y: 0 }
    const at = !locked && wanted.get(id)
    const stored = model.layout[id]
    if (!at) {
      origins.set(id, { x: origin.x + (stored?.x ?? 0), y: origin.y + (stored?.y ?? 0) })
      continue
    }
    origins.set(id, at)
    const x = at.x - origin.x
    const y = at.y - origin.y
    if (stored?.x !== x || stored.y !== y) relative.push({ id, x, y })
    if (settle) drops.push(at)
  }
  // Moving the whole set together also shifts any manually routed links between them.
  const moved = relative.length ? moveBlocks(model, relative) : model
  return drops.reduce((result, at) => dropNode(result, at.id, at), moved)
}

export function canvasConnect(model: Model, other: Model, from: string, to: string): Model {
  const connected = connectPlanBlocks(model, from, to)
  if (connected === model) return model
  const edge = connected.edges.at(-1)!
  const reserved = planIds(other)
  if (!reserved.has(edge.id)) return connected
  const id = freshId(new Set([...planIds(model), ...reserved]))('e')
  return { ...connected, edges: [...model.edges, { ...edge, id }] }
}

export function canvasRemove(model: Model, nodes: readonly string[], edges: readonly string[]): Model {
  const chosen = new Set(nodes)
  const links = new Set(edges)
  const blocks = model.nodes.filter(node => !node.locked && chosen.has(node.id)).map(node => node.id)
  const lines = model.edges.filter(edge => links.has(edge.id)).map(edge => edge.id)
  // removeElements releases a group's children in place and cleans up dangling links.
  return blocks.length || lines.length ? removeElements(model, blocks, lines) : model
}

export function canvasResize(model: Model, id: string, w: number, h: number): Model {
  if (![w, h].every(n => Number.isFinite(n) && n > 0)) return model
  if (!model.nodes.some(node => node.id === id && !node.locked)) return model
  const box = model.layout[id]
  return box?.w === w && box.h === h ? model : resizeBlock(model, id, { w, h })
}
