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
  control?: { x: number; y: number }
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
  const columns = orderedColumns(participants, relations)
  columns.forEach((column, x) =>
    column.forEach((one, y) => {
      nodes.push({ id: one.id, x: MARGIN + x * (NODE_W + GAP_X), y: MARGIN + y * (NODE_H + GAP_Y), w: NODE_W, h: NODE_H })
    }),
  )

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

  const lanes = lanesOf(known)
  // Every join led around the drawing owns the whole line it runs on: the channel below the
  // drawing counts its lines across all detours and never runs out, and a column's side channel
  // holds three — a fourth detour round the same column takes its own line below the drawing
  // instead. So no two detours ever draw one path over another, however many bend the same way.
  // The short legs that step into a channel share their gap's lines — five in a gap of the wide
  // drawing — but a shared step never hides a join: the run it belongs to stays its alone.
  let under = 0
  const gapLines = new Map<number, number>()
  const columnLines = new Map<number, number>()
  const edgeLines = new Map<string, number>()
  const edges: ContextLayoutEdge[] = known.flatMap((relation) => {
    const from = boxOf.get(relation.from)!
    const to = boxOf.get(relation.to)!
    const lane = lanes.get(relation.id)!
    const crosses = (first: { x: number; y: number }, last: { x: number; y: number }) =>
      others(relation).some((node) => segmentMeets(node, first, last))
    if (from.x === to.x) {
      // One under another: out of the foot, in at the head — or, when boxes stand between, led
      // round the column on counted lines, or below the drawing when the column's three are gone.
      const down = from.y < to.y
      const step = down ? 1 : -1
      const straight = [
        { x: from.x + from.w / 2, y: down ? from.y + from.h : from.y },
        { x: to.x + to.w / 2, y: down ? to.y : to.y + to.h },
      ]
      if (!crosses(straight[0]!, straight[1]!)) return [directEdge(relation, straight, lane, true)]
      const channelTurn = turn(columnLines, from.x)
      if (channelTurn < 3) {
        // The legs take turns per box edge they step to, not per join, so a join leaving where
        // another lands still steps to a line of its own.
        const outTurn = turn(edgeLines, `${relation.from}|${down ? 'foot' : 'head'}`) % 3
        const inTurn = turn(edgeLines, `${relation.to}|${down ? 'head' : 'foot'}`) % 3
        const channel = from.x + NODE_W + 24 + channelTurn * 28
        const out = { x: from.x + from.w / 2 + from.w / 6 + outTurn * 12, y: straight[0]!.y + step * (5 + outTurn * 9) }
        const into = { x: to.x + to.w / 2 + to.w / 6 + inTurn * 12, y: straight[1]!.y - step * (5 + inTurn * 9) }
        return [asEdge(relation, [{ x: out.x, y: straight[0]!.y }, out, { x: channel, y: out.y }, { x: channel, y: into.y }, into, { x: into.x, y: straight[1]!.y }])]
      }
      const leave = anchor.get(`${relation.id}|out`)!
      const land = anchor.get(`${relation.id}|in`)!
      const y = channelY + 16 + under++ * 32
      const out = { x: leave.x - (37 + (turn(gapLines, from.x - GAP_X) % 5) * 12), y: leave.y }
      const into = { x: land.x + (37 + (turn(gapLines, to.x + to.w) % 5) * 12), y: land.y }
      return [asEdge(relation, [leave, out, { x: out.x, y }, { x: into.x, y }, into, land])]
    }
    const leave = anchor.get(`${relation.id}|out`)!
    const land = anchor.get(`${relation.id}|in`)!
    if (!crosses(leave, land)) return [directEdge(relation, [leave, land], lane, false)]
    // Led under: out of the box it leaves, down the gap beside its column, along a line of the
    // channel below the drawing that no other detour holds, up the gap beside the one it reaches,
    // and in at its side. Every leg runs through a gap, so it crosses nothing.
    const side = from.x < to.x ? 1 : -1
    const y = channelY + 16 + under++ * 32
    const out = { x: leave.x + side * (37 + (turn(gapLines, side > 0 ? from.x + from.w : from.x - GAP_X) % 5) * 12), y: leave.y }
    const into = { x: land.x - side * (37 + (turn(gapLines, side > 0 ? to.x - GAP_X : to.x + to.w) % 5) * 12), y: land.y }
    return [asEdge(relation, [leave, out, { x: out.x, y }, { x: into.x, y }, into, land])]
  })

  // A detour led round the leftmost column steps into the gap left of it, past the sheet's first
  // pixel. The whole drawing moves right by what its leftmost routed point lacks, the width with
  // it, so nothing drawn sits left of the sheet — and no join is cut by the drawing's own edge.
  const leftmost = Math.min(...nodes.map((node) => node.x), ...edges.flatMap((edge) => edge.points.map((point) => point.x)), ...edges.map((edge) => edge.control?.x ?? Infinity))
  if (leftmost < MARGIN) {
    const move = MARGIN - leftmost
    for (const node of nodes) node.x += move
    for (const edge of edges) {
      for (const point of edge.points) point.x += move
      if (edge.control) edge.control.x += move
    }
  }

  const width = Math.max(0, ...nodes.map((node) => node.x + node.w), ...edges.flatMap((edge) => edge.points.map((point) => point.x))) + MARGIN
  const height = Math.max(channelY, ...edges.flatMap((edge) => edge.points.map((point) => point.y))) + MARGIN
  return { nodes, edges, width, height }
}

// Sweep from left to right. Stable sorting keeps ties in the original reading order.
function orderedColumns(participants: readonly ContextParticipant[], relations: readonly ContextRelation[]) {
  const columns: ContextParticipant[][] = [[], [], [], [], []]
  const neighbours = new Map<string, Set<string>>()
  for (const one of participants) {
    const column = one.indirect && one.role === 'external' ? INDIRECT_COLUMN : COLUMN_OF[one.role]
    columns[column]!.push(one)
    neighbours.set(one.id, new Set())
  }
  for (const { from, to } of relations) {
    neighbours.get(from)?.add(to)
    neighbours.get(to)?.add(from)
  }
  const position = new Map<string, number>()
  for (const column of columns) {
    const score = column.map((one, index) => {
      const ranks = [...neighbours.get(one.id)!].flatMap((id) => position.get(id) ?? [])
      return [one.id, ranks.length ? ranks.reduce((a, b) => a + b, 0) / ranks.length : index] as const
    })
    const rank = new Map(score)
    column.sort((a, b) => rank.get(a.id)! - rank.get(b.id)!)
    column.forEach((one, index) => position.set(one.id, index))
  }
  return columns.filter((column) => column.length)
}

// Assign offsets in drawing coordinates so reversing an edge never reverses its lane.
function lanesOf(relations: readonly ContextRelation[]) {
  const pairs = new Map<string, string[]>()
  for (const { id, from, to } of relations) {
    const key = JSON.stringify([from, to].sort())
    const group = pairs.get(key) ?? []
    group.push(id)
    pairs.set(key, group)
  }
  const lanes = new Map<string, number>()
  for (const ids of pairs.values()) {
    ids.forEach((id, i) => lanes.set(id, (i - (ids.length - 1) / 2) * 32))
  }
  return lanes
}

/** The next turn on a group of lines: taken in order, wrapping when the group runs out of room. */
function turn(lines: Map<unknown, number>, key: unknown): number {
  const at = lines.get(key) ?? 0
  lines.set(key, at + 1)
  return at
}

type Points = ContextLayoutEdge['points']

function asEdge({ id, from, to }: ContextRelation, points: Points): ContextLayoutEdge {
  return { id, from, to, points }
}

function directEdge(relation: ContextRelation, points: Points, lane: number, vertical: boolean) {
  const edge = asEdge(relation, points)
  if (!lane) return edge
  const a = points[0]!
  const b = points[1]!
  edge.control = {
    x: (a.x + b.x) / 2 + (vertical ? 2 * lane : 0),
    y: (a.y + b.y) / 2 + (vertical ? 0 : 2 * lane),
  }
  return edge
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

export type ContextLayoutVertical = ContextLayout

/**
 * The same participants and joins, stood in rows one under another so a narrow page reads them
 * without shrinking anything: each row wraps at the width it is given, and a join runs from the
 * box above to the box below (or across, when two boxes share a row).
 */
export function contextLayoutVerticalOf(participants: readonly ContextParticipant[], relations: readonly ContextRelation[], width: number): ContextLayoutVertical {
  const nodes: ContextLayoutNode[] = []
  const spanX = Math.max(width - MARGIN * 2, NODE_W)

  for (const here of orderedColumns(participants, relations)) {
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
      lineBottom = Math.max(lineBottom, cursorY + NODE_H)
      cursorX += NODE_W + GAP_X
    }
  }

  const boxOf = new Map(nodes.map((node) => [node.id, node]))
  const others = (edge: { from: string; to: string }) => nodes.filter((node) => node.id !== edge.from && node.id !== edge.to)
  // A join whose straight line would run across a box is led around the right-hand edge of the
  // drawing, in a channel nothing stands in.
  const channelX = nodes.length === 0 ? 0 : Math.max(...nodes.map((node) => node.x + node.w)) + 24

  const lanes = lanesOf(relations)
  // The joins led round the right edge take the next free line of the channel, counted across all
  // of them, and the legs that step into it take turns within their own row's gap — the same
  // counting as the wide drawing, so two pairs never draw one path over another.
  let around = 0
  const rowLines = new Map<number, number>()
  const edges: ContextLayoutEdge[] = relations.flatMap((relation) => {
    const from = boxOf.get(relation.from)
    const to = boxOf.get(relation.to)
    if (!from || !to) return []
    const lane = lanes.get(relation.id)!
    if (from.y === to.y) {
      const right = to.x > from.x
      return [
        directEdge(
          relation,
          [
            { x: right ? from.x + from.w : from.x, y: from.y + NODE_H / 2 },
            { x: right ? to.x : to.x + to.w, y: to.y + NODE_H / 2 },
          ],
          lane,
          false,
        ),
      ]
    }
    const down = from.y < to.y
    const step = down ? 1 : -1
    const straight = [
      { x: from.x + from.w / 2, y: down ? from.y + from.h : from.y },
      { x: to.x + to.w / 2, y: down ? to.y : to.y + to.h },
    ]
    if (!others(relation).some((node) => segmentMeets(node, straight[0]!, straight[1]!))) {
      return [directEdge(relation, straight, lane, true)]
    }
    // Led round the right edge, each detour on a line of its own — the channel counts across all
    // detours and never runs out; the legs take turns within their row's gap, four lines to it,
    // leaving the middle free for taps on the short joins between adjacent boxes.
    const outTurn = turn(rowLines, straight[0]!.y) % 4
    const inTurn = turn(rowLines, straight[1]!.y) % 4
    const run = channelX + around++ * 32
    const out = { x: from.x + from.w / 2 + from.w / 6 + outTurn * 12, y: straight[0]!.y + step * (5 + outTurn * 6) }
    const into = { x: to.x + to.w / 2 + to.w / 6 + inTurn * 12, y: straight[1]!.y - step * (5 + inTurn * 6) }
    return [asEdge(relation, [{ x: out.x, y: straight[0]!.y }, out, { x: run, y: out.y }, { x: run, y: into.y }, into, { x: into.x, y: straight[1]!.y }])]
  })

  const width_ = Math.max(channelX, ...edges.flatMap((edge) => edge.points.map((point) => point.x))) + MARGIN
  const height = nodes.length === 0 ? 0 : Math.max(...nodes.map((node) => node.y + node.h)) + MARGIN
  return { nodes, edges, width: width_, height }
}
