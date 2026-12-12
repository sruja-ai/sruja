import { absoluteOf, groupAt, storedOf } from '../model/groups.ts'
import type { Point } from '../model/ops.ts'
import type { Model } from '../model/types.ts'

/*
 * Where dragged blocks will land, worked out from what the canvas library says about the drag. It
 * is kept apart from the canvas so it can be checked without drawing anything.
 */

/** A block being dragged, as the canvas library reports it: where its top-left corner is, relative to its group. */
export type Dragged = { id: string; parentId?: string; position: Point }

/**
 * The dragged blocks that can change group, each with the point on the canvas its top-left corner
 * is at. A block whose group is being dragged as well moves with that group and stays inside it.
 */
export function landed(model: Model, dragged: readonly Dragged[]): { id: string; at: Point }[] {
  const moving = new Set(dragged.map((node) => node.id))
  return dragged.flatMap((node) => {
    if (node.parentId !== undefined && moving.has(node.parentId)) return []
    const group = node.parentId === undefined ? { x: 0, y: 0 } : absoluteOf(model, node.parentId)
    return [{ id: node.id, at: { x: group.x + node.position.x, y: group.y + node.position.y } }]
  })
}

/** The group one of the dragged blocks will land in, since its middle is over it. */
export function groupUnder(model: Model, dragged: readonly Dragged[]): string | undefined {
  for (const { id, at } of landed(model, dragged)) {
    const { w, h } = storedOf(model, id)
    const group = groupAt(model, { x: at.x + w / 2, y: at.y + h / 2 }, id)
    if (group) return group.id
  }
  return undefined
}
