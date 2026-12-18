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
/** Wide enough that the words of a join fit between two columns, beside the line they belong to. */
const GAP_X = 110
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

  const columnOf = new Map<string, number>()
  for (const one of participants) {
    const column = columnFor(one)
    columnOf.set(one.id, column)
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

  // A role with nobody in it leaves a hole in the row: the standing columns are pulled together, so
  // no empty stretch of canvas sits where a participant might have been.
  const standing = [...columnAt.keys()].toSorted((first, second) => first - second)
  const pulledTo = new Map(standing.map((column, index) => [column, MARGIN + index * (NODE_W + GAP_X)]))
  for (const node of nodes) node.x = pulledTo.get(columnOf.get(node.id)!) ?? node.x
  for (const [column, at] of columnAt) at.x = pulledTo.get(column)!

  const boxOf = new Map(nodes.map((node) => [node.id, node]))
  // A join whose straight line would run across a participant it says nothing of is led underneath
  // the drawing instead, in a channel below the lowest box.
  const channelY = nodes.length === 0 ? 0 : Math.max(...nodes.map((node) => node.y + node.h)) + GAP_Y / 2
  const others = (edge: { from: string; to: string }) => nodes.filter((node) => node.id !== edge.from && node.id !== edge.to)

  const known = relations.filter((relation) => boxOf.has(relation.from) && boxOf.has(relation.to))

  // Where each join leaves and lands. When several leave one side of a box, they spread along that
  // side in the order of what they reach, so no two run from the same point and cross on the way.
  const anchor = new Map<string, { x: number; y: number }>()
  const spread = (at: 'out' | 'in'): void => {
    const groups = new Map<string, { side: 'right' | 'left'; node: ContextLayoutNode; relations: ContextRelation[] }>()
    for (const relation of known) {
      const from = boxOf.get(relation.from)!
      const to = boxOf.get(relation.to)!
      const node = at === 'out' ? from : to
      const side: 'right' | 'left' = to.x > from.x ? (at === 'out' ? 'right' : 'left') : at === 'out' ? 'left' : 'right'
      const key = `${node.id}|${at}|${side}`
      const group = groups.get(key)
      if (group) group.relations.push(relation)
      else groups.set(key, { side, node, relations: [relation] })
    }
    for (const { side, node, relations: group } of groups.values()) {
      const ordered = group.toSorted((first, second) => {
        const firstOther = boxOf.get(at === 'out' ? first.to : first.from)!
        const secondOther = boxOf.get(at === 'out' ? second.to : second.from)!
        return firstOther.y - secondOther.y
      })
      ordered.forEach((relation, index) => {
        anchor.set(`${relation.id}|${at}`, { x: side === 'right' ? node.x + node.w : node.x, y: node.y + ((index + 1) / (ordered.length + 1)) * node.h })
      })
    }
  }
  spread('out')
  spread('in')

  const placed: { x1: number; x2: number; y: number }[] = []
  const edges: ContextLayoutEdge[] = known.flatMap((relation) => {
    const from = boxOf.get(relation.from)!
    const to = boxOf.get(relation.to)!
    const leave = anchor.get(`${relation.id}|out`)!
    const land = anchor.get(`${relation.id}|in`)!
    // A join leaves the side that faces the one it reaches: out at the right when the way runs to
    // the right, out at the left when it runs back.
    const straight = [
      { x: leave.x, y: leave.y },
      { x: land.x, y: land.y },
    ]
    const crossed = others(relation).find((node) => segmentMeets(node, straight[0]!, straight[1]!))
    if (crossed === undefined) return [asEdge(relation, straight, labelAtOf(midway(straight, relation.label), relation.label, nodes, placed))]
    // Led under: out of the box it leaves, down the gap beside its column, along the channel below
    // the drawing, up the gap beside the one it reaches, and in at its side. Every leg runs through
    // a gap, so it crosses nothing.
    const points =
      to.x > from.x
        ? [
            { x: from.x + from.w, y: leave.y },
            { x: from.x + from.w + GAP_X / 2, y: leave.y },
            { x: from.x + from.w + GAP_X / 2, y: channelY },
            { x: to.x - GAP_X / 2, y: channelY },
            { x: to.x - GAP_X / 2, y: land.y },
            { x: to.x, y: land.y },
          ]
        : [
            { x: from.x, y: leave.y },
            { x: from.x - GAP_X / 2, y: leave.y },
            { x: from.x - GAP_X / 2, y: channelY },
            { x: to.x + to.w + GAP_X / 2, y: channelY },
            { x: to.x + to.w + GAP_X / 2, y: land.y },
            { x: to.x + to.w, y: land.y },
          ]
    const across = points[2]!
    const back = points[3]!
    return [asEdge(relation, points, labelAtOf({ x: (across.x + back.x) / 2, y: (across.y + back.y) / 2 - 6 }, relation.label, nodes, placed))]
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

/** How wide the chip behind a label is drawn: a near guess at the text's width, a word over is fine. */
export function chipWidthOf(label: string): number {
  return Math.round(label.length * 6.1) + 12
}

/** Where a label is set: at the middle of its line, moved to the nearest clear band when a box, or
    the chip of a label already placed, would sit under it. The placed ones are left behind so the
    next label takes the next band instead of the same one. */
function labelAtOf(
  middle: { x: number; y: number } | null,
  label: string,
  nodes: readonly ContextLayoutNode[],
  placed: { x1: number; x2: number; y: number }[],
): { x: number; y: number } | null {
  if (middle === null) return null
  const width = chipWidthOf(label)
  const x1 = middle.x - width / 2
  const x2 = middle.x + width / 2
  const covered = (y: number) =>
    nodes.some((node) => x2 > node.x && x1 < node.x + node.w && y - 10 < node.y + node.h && y + 10 > node.y) ||
    placed.some((one) => x2 > one.x1 && x1 < one.x2 && Math.abs(y - one.y) < 20)
  if (!covered(middle.y)) {
    placed.push({ x1, x2, y: middle.y })
    return middle
  }
  const bands: number[] = []
  for (const node of nodes) bands.push(node.y - 13, node.y + node.h + 13)
  const ordered = [...new Set(bands)].toSorted((first, second) => Math.abs(first - middle.y) - Math.abs(second - middle.y))
  const clear = ordered.find((y) => y >= 12 && !covered(y))
  const said = clear === undefined ? middle.y : clear
  placed.push({ x1, x2, y: said })
  return { x: middle.x, y: said }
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

/** The rows a vertical context stands in, top to bottom: the people, their apps, the system, then
    what is outside it, the indirect ones last. */
const ROWS_OF: ContextRole[][] = [['person'], ['client'], ['system'], ['external']]

export type ContextLayoutVertical = ContextLayout

/**
 * The same participants and joins, stood in rows one under another so a narrow page reads them
 * without shrinking anything: each row wraps at the width it is given, and a join runs from the
 * box above to the box below (or across, when two boxes share a row). The words of the joins sit
 * beside their lines as in the wide drawing.
 */
export function contextLayoutVerticalOf(participants: readonly ContextParticipant[], relations: readonly ContextRelation[], width: number): ContextLayoutVertical {
  const nodes: ContextLayoutNode[] = []
  const rowOf = new Map<string, number>()
  const spanX = Math.max(width - MARGIN * 2, NODE_W)

  for (const roles of ROWS_OF) {
    const here = participants.filter((one) => roles.includes(one.role))
    if (here.length === 0) continue
    const rowIndex = rowOf.size
    const top = nodes.length > 0 ? Math.max(...nodes.map((node) => node.y + node.h)) + GAP_Y : MARGIN
    let cursorX = MARGIN
    let cursorY = top
    let lineBottom = top + NODE_H
    for (const one of here) {
      // A row wraps at the width it was given, so nothing runs off the page.
      if (cursorX + NODE_W > MARGIN + spanX && cursorX > MARGIN) {
        cursorX = MARGIN
        cursorY = lineBottom + GAP_Y
        lineBottom = cursorY + NODE_H
      }
      nodes.push({ id: one.id, x: cursorX, y: cursorY, w: NODE_W, h: NODE_H })
      rowOf.set(one.id, rowIndex)
      lineBottom = Math.max(lineBottom, cursorY + NODE_H)
      cursorX += NODE_W + GAP_X
    }
  }

  const boxOf = new Map(nodes.map((node) => [node.id, node]))
  const others = (edge: { from: string; to: string }) => nodes.filter((node) => node.id !== edge.from && node.id !== edge.to)
  // A join whose straight line would run across a box is led around the right-hand edge of the
  // drawing, in a channel nothing stands in.
  const channelX = nodes.length === 0 ? 0 : Math.max(...nodes.map((node) => node.x + node.w)) + 24

  const edges: ContextLayoutEdge[] = relations.flatMap((relation) => {
    const from = boxOf.get(relation.from)
    const to = boxOf.get(relation.to)
    if (!from || !to) return []
    const fromRow = rowOf.get(relation.from) ?? 0
    const toRow = rowOf.get(relation.to) ?? 0
    let points: { x: number; y: number }[]
    let labelAt: { x: number; y: number } | null
    if (toRow > fromRow) {
      // Down the page: out of the box's foot, in at the head of the one it reaches — led around
      // the right edge when a box stands in the straight line's way.
      const straight = [
        { x: from.x + from.w / 2, y: from.y + from.h },
        { x: to.x + to.w / 2, y: to.y },
      ]
      const crossed = others(relation).find((node) => segmentMeets(node, straight[0]!, straight[1]!))
      if (crossed === undefined) {
        points = straight
        labelAt = midway(points, relation.label)
      } else {
        points = [
          { x: from.x + from.w / 2, y: from.y + from.h },
          { x: channelX, y: from.y + from.h },
          { x: channelX, y: to.y - GAP_Y / 2 },
          { x: to.x + to.w / 2, y: to.y - GAP_Y / 2 },
          { x: to.x + to.w / 2, y: to.y },
        ]
        const across = points[2]!
        const back = points[3]!
        labelAt = relation.label.trim() === '' ? null : { x: (across.x + back.x) / 2 + 8, y: (across.y + back.y) / 2 }
      }
    } else if (toRow < fromRow) {
      points = [
        { x: from.x + from.w / 2, y: from.y },
        { x: to.x + to.w / 2, y: to.y + to.h },
      ]
      labelAt = midway(points, relation.label)
    } else {
      // Along one row: out of the side that faces the other.
      points =
        to.x > from.x
          ? [
              { x: from.x + from.w, y: from.y + NODE_H / 2 },
              { x: to.x, y: to.y + NODE_H / 2 },
            ]
          : [
              { x: from.x, y: from.y + NODE_H / 2 },
              { x: to.x + to.w, y: to.y + NODE_H / 2 },
            ]
      labelAt = midway(points, relation.label)
    }
    return [asEdge(relation, points, labelAt)]
  })

  const width_ = Math.max(nodes.length === 0 ? 0 : Math.max(...nodes.map((node) => node.x + node.w)), channelX) + MARGIN
  const height = nodes.length === 0 ? 0 : Math.max(...nodes.map((node) => node.y + node.h)) + MARGIN
  return { nodes, edges, width: width_, height }
}
