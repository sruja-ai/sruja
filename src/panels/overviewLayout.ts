import type { ContextParticipant, ContextRelation, ContextRole } from './systemOverview.ts'

/*
 * Where the context's participants stand, and how the joins run between them. The map is a small
 * drawing of its own, so — like the canvas — it is measured in numbers here and drawn at those
 * sizes; the interface tokens have no say in the geometry, only in its colour and type.
 */

/** The column a role stands in: people, then their apps, the system, then what is outside it. */
const COLUMN_OF: Record<ContextRole, number> = { person: 0, client: 1, system: 2, external: 3 }

const NODE_W = 168
const NODE_H = 64
const GAP_X = 56
const GAP_Y = 28
const MARGIN = 16
/** The column the indirect participants move out to, one step beyond the direct ones. */
const INDIRECT_COLUMN = 4

export type ContextLayoutNode = { id: string; x: number; y: number; w: number; h: number }

export type ContextLayoutEdge = {
  id: string
  from: string
  to: string
  /** The line to draw, first point at the participant it leaves, last at the one it reaches. */
  points: { x: number; y: number }[]
  /** Where the words sit, or null when the join says nothing. */
  labelAt: { x: number; y: number } | null
}

export type ContextLayout = {
  nodes: ContextLayoutNode[]
  edges: ContextLayoutEdge[]
  width: number
  height: number
}

/** Where each participant stands, and the joins between them as lines to draw. */
export function contextLayoutOf(participants: readonly ContextParticipant[], relations: readonly ContextRelation[]): ContextLayout {
  const nodes: ContextLayoutNode[] = []
  const columnAt = new Map<number, { x: number; nextY: number }>()

  const columnFor = (one: ContextParticipant) => (one.indirect && one.role === 'external' ? INDIRECT_COLUMN : COLUMN_OF[one.role])

  for (const one of participants) {
    const column = columnFor(one)
    const at = columnAt.get(column)
    if (at) {
      nodes.push({ id: one.id, x: at.x, y: at.nextY, w: NODE_W, h: NODE_H })
      at.nextY += NODE_H + GAP_Y
    } else {
      const x = MARGIN + column * (NODE_W + GAP_X)
      columnAt.set(column, { x, nextY: MARGIN + NODE_H + GAP_Y })
      nodes.push({ id: one.id, x, y: MARGIN, w: NODE_W, h: NODE_H })
    }
  }

  const boxOf = new Map(nodes.map((node) => [node.id, node]))
  // A join whose straight line would run across a participant it says nothing of is led underneath
  // the drawing instead, in a channel below the lowest box.
  const channelY = nodes.length === 0 ? 0 : Math.max(...nodes.map((node) => node.y + node.h)) + GAP_Y / 2
  const others = (edge: { from: string; to: string }) => nodes.filter((node) => node.id !== edge.from && node.id !== edge.to)

  const edges: ContextLayoutEdge[] = relations.flatMap((relation) => {
    const from = boxOf.get(relation.from)
    const to = boxOf.get(relation.to)
    if (!from || !to) return []
    const fromY = from.y + NODE_H / 2
    const toY = to.y + NODE_H / 2
    // A join leaves the side that faces the one it reaches: out at the right when the way runs to
    // the right, out at the left when it runs back.
    const straight =
      to.x > from.x
        ? [
            { x: from.x + from.w, y: fromY },
            { x: to.x, y: toY },
          ]
        : [
            { x: from.x, y: fromY },
            { x: to.x + to.w, y: toY },
          ]
    const crossed = others(relation).find((node) => segmentMeets(node, straight[0]!, straight[1]!))
    if (crossed === undefined) return [asEdge(relation, straight, midway(straight, relation.label))]
    // Led under: out of the box it leaves, down the gap beside its column, along the channel below
    // the drawing, up the gap beside the one it reaches, and in at its side. Every leg runs through
    // a gap, so it crosses nothing.
    const points =
      to.x > from.x
        ? [
            { x: from.x + from.w, y: fromY },
            { x: from.x + from.w + GAP_X / 2, y: fromY },
            { x: from.x + from.w + GAP_X / 2, y: channelY },
            { x: to.x - GAP_X / 2, y: channelY },
            { x: to.x - GAP_X / 2, y: toY },
            { x: to.x, y: toY },
          ]
        : [
            { x: from.x, y: fromY },
            { x: from.x - GAP_X / 2, y: fromY },
            { x: from.x - GAP_X / 2, y: channelY },
            { x: to.x + to.w + GAP_X / 2, y: channelY },
            { x: to.x + to.w + GAP_X / 2, y: toY },
            { x: to.x + to.w, y: toY },
          ]
    const across = points[2]!
    const back = points[3]!
    return [asEdge(relation, points, relation.label.trim() === '' ? null : { x: (across.x + back.x) / 2, y: (across.y + back.y) / 2 - 6 })]
  })

  const columns = [...columnAt.keys()]
  const width = columns.length === 0 ? 0 : Math.max(...columns.map((column) => (columnAt.get(column)?.x ?? 0) + NODE_W)) + MARGIN
  const height = Math.max(nodes.length === 0 ? 0 : Math.max(...nodes.map((node) => node.y + node.h)), channelY) + MARGIN
  return { nodes, edges, width, height }
}

function asEdge(relation: ContextRelation, points: { x: number; y: number }[], labelAt: { x: number; y: number } | null): ContextLayoutEdge {
  return { id: relation.id, from: relation.from, to: relation.to, points, labelAt }
}

function midway(points: { x: number; y: number }[], label: string): { x: number; y: number } | null {
  const first = points[0]!
  const last = points[1]!
  return label.trim() === '' ? null : { x: (first.x + last.x) / 2, y: (first.y + last.y) / 2 - 6 }
}

/** Whether the straight line between two points runs across a box. */
function segmentMeets(box: ContextLayoutNode, first: { x: number; y: number }, last: { x: number; y: number }): boolean {
  // Walk the line by a tenth of its length; a drawing of a handful of boxes makes this cheap, and
  // it stays right for the slanted joins a straight column layout draws.
  const steps = 24
  for (let at = 1; at < steps; at++) {
    const part = at / steps
    const x = first.x + (last.x - first.x) * part
    const y = first.y + (last.y - first.y) * part
    if (x > box.x && x < box.x + box.w && y > box.y && y < box.y + box.h) return true
  }
  return false
}
