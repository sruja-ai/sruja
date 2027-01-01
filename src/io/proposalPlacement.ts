import { absoluteOf, boundsOf, rectOf, storedOf } from '../model/groups.ts'
import { ROW_GAP, clearAt, overlappingIds, overlapsOf, spaceInFrame } from '../model/overlaps.ts'
import type { Point } from '../model/ops.ts'
import type { Model, ModelNode } from '../model/types.ts'
import { changedBetween, type ChangedEntities } from './proposalChange.ts'

/*
 * Where the blocks a proposal adds go. Validation gives a block that arrives with no position a
 * column at the right of the drawing (`model/diagramReader.ts`), which hides the path the proposal
 * makes: a queue added between two services belongs between them. So the position is fixed here,
 * on the model the plan builds and before validation sees it. Nothing else moves, and the model
 * given is never changed.
 */

/** The connections of the new path: those the proposal adds, and those it retargets to another block. */
function joinsOf(changes: ChangedEntities): ReadonlySet<string> {
  return new Set([
    ...changes.connectionsAdded,
    ...changes.connectionsChanged.filter(({ fields }) => fields.includes('from') || fields.includes('to')).map(({ id }) => id),
  ])
}

/** The blocks at the other ends of the new path's connections that join `id`. */
function endsOf(model: Model, joins: ReadonlySet<string>, id: string): string[] {
  return model.edges.filter((edge) => joins.has(edge.id) && (edge.from === id || edge.to === id)).map((edge) => (edge.from === id ? edge.to : edge.from))
}

/** The centre of a block on the canvas, counting in the groups it is inside. */
function centreOf(model: Model, id: string): Point {
  const { x, y } = absoluteOf(model, id)
  const { w, h } = storedOf(model, id)
  return { x: x + w / 2, y: y + h / 2 }
}

/** Where a new block of this size is headed, before anything in the way is considered: its centre between the centres of the blocks its path runs through. */
function headedFor(model: Model, base: Model, changes: ChangedEntities, joins: ReadonlySet<string>, id: string, size: { w: number; h: number }): Point {
  const gone = base.edges.filter((edge) => changes.connectionsRemoved.includes(edge.id)).flatMap((edge) => [edge.from, edge.to])
  const ends = [...new Set(endsOf(model, joins, id))]
  // Only a block that is still in the drawing and has a place says where the path runs.
  const centres = (ends.length > 0 ? ends : gone)
    .filter((end) => model.layout[end] !== undefined && model.nodes.some((node) => node.id === end))
    .map((end) => centreOf(model, end))
  const [first, ...rest] = centres
  if (first === undefined) {
    // Nothing to go by: below everything in the base drawing, at its left edge.
    const below = boundsOf(base.nodes.map((node) => rectOf(base, node.id)))
    return below === undefined ? { x: 0, y: 0 } : { x: below.x, y: below.y + below.h + ROW_GAP }
  }
  const sum = rest.reduce((at, centre) => ({ x: at.x + centre.x, y: at.y + centre.y }), first)
  return { x: sum.x / centres.length - size.w / 2, y: sum.y / centres.length - size.h / 2 }
}

/**
 * `next` with every block it adds over `base` that has no position, or sits on an occupied one,
 * placed on clear ground: between the blocks its new path joins, else between the ends of the
 * connections removed, else below the base drawing; inside its group, in that group's own
 * coordinates, when it has one. Throws when that group has no room for it, rather than putting the
 * block outside its group. The same `next` when nothing needed placing.
 */
export function placeAdditions(base: Model, next: Model): Model {
  const changes = changedBetween(base, next)
  const added = new Set(changes.blocksAdded)
  if (added.size === 0) return next
  const joins = joinsOf(changes)
  // A block added with no position sits at the origin as far as the overlap check is concerned, so it is left out of everyone's way but its own.
  const ground = (model: Model, placing?: string): Model => ({
    ...model,
    nodes: model.nodes.filter((node) => node.id !== placing && (model.layout[node.id] !== undefined || !added.has(node.id))),
  })
  const crowded = overlappingIds(overlapsOf(ground(next)))
  const at = (model: Model, id: string, point: Point, size: { w: number; h: number }): Model => ({ ...model, layout: { ...model.layout, [id]: { x: point.x, y: point.y, w: size.w, h: size.h } } })

  // Whichever of the additions goes first is decided as they are placed (`nextUp`).
  const pending = next.nodes.filter((node) => added.has(node.id) && !(next.layout[node.id] !== undefined && !crowded.has(node.id)))
  const placed = new Set(next.nodes.map((node) => node.id).filter((id) => next.layout[id] !== undefined))
  let current = next
  for (let node = nextUp(pending, current, joins, placed); node !== undefined; node = nextUp(pending, current, joins, placed)) {
    const { id } = node
    const { w, h } = storedOf(current, id)
    const size = { w, h }
    const parent = node.parent
    if (parent !== undefined) {
      const spot = spaceInFrame(ground(current, id), parent, size)
      if (spot === undefined) throw new Error(`The group "${current.nodes.find((one) => one.id === parent)?.name ?? parent}" has no room for "${node.name}".`)
      const origin = absoluteOf(current, parent)
      current = at(current, id, { x: spot.x - origin.x, y: spot.y - origin.y }, size)
    } else {
      current = at(current, id, clearAt(ground(current, id), headedFor(current, base, changes, joins, id, size), size), size)
    }
    placed.add(id)
  }
  return current
}

/** The next addition to place, taken out of `pending`: one whose group is placed already, and of those one joined to a block already placed, so it lands on that path; otherwise the first whose group is placed. */
function nextUp(pending: ModelNode[], model: Model, joins: ReadonlySet<string>, placed: ReadonlySet<string>): ModelNode | undefined {
  const housed = (node: ModelNode) => node.parent === undefined || placed.has(node.parent)
  const joined = (node: ModelNode) => endsOf(model, joins, node.id).some((end) => placed.has(end))
  const at = [pending.findIndex((node) => housed(node) && joined(node)), pending.findIndex(housed)].find((index) => index >= 0) ?? 0
  return pending.splice(at, 1)[0]
}
