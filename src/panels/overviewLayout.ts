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

/** Spacing between parallel vertical tracks in a column gap (exceeds 16px hit diameter). */
const GAP_TRACK_STEP = 18
const GAP_TRACK_MARGIN = 19
const GAP_TRACK_PAD = 18
/** Spacing between parallel long gutter runs (bottom/right channels). */
const CHANNEL_STEP = 32
const CHANNEL_SPAN_PAD = 24
/** Spacing between horizontal detour stubs / same-row skip tracks inside inter-row gaps. */
const ROW_TRACK_STEP = 18
const ROW_TRACK_MARGIN = 14
const ROW_TRACK_PAD = 18
/** Maximum number of cached layouts across topology + width buckets. */
const LAYOUT_CACHE_LIMIT = 64
/** Maximum bidirectional ordering sweep rounds. */
const MAX_ORDER_SWEEPS = 4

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

/** Interval-reusing track allocator: assigns the lowest track whose occupied spans stay clear by `pad`. */
class LaneAllocator {
  private readonly tracks: [number, number][][] = []
  private readonly pad: number

  constructor(pad: number) {
    this.pad = pad
  }

  alloc(a: number, b: number): number {
    const start = Math.min(a, b)
    const end = Math.max(a, b)
    for (let track = 0; track < this.tracks.length; track++) {
      const used = this.tracks[track]!
      if (used.every(([s, e]) => end + this.pad <= s || start >= e + this.pad)) {
        used.push([start, end])
        return track
      }
    }
    this.tracks.push([[start, end]])
    return this.tracks.length - 1
  }

  get count(): number {
    return this.tracks.length
  }
}

const layoutCache = new Map<string, ContextLayout>()

function cacheKeyOf(mode: 'h' | 'v', participants: readonly ContextParticipant[], relations: readonly ContextRelation[], bucket: number): string {
  const nodes = participants.map((one) => [one.id, one.role, one.indirect ? 1 : 0])
  const edges = relations.map((one) => [one.id, one.from, one.to])
  return JSON.stringify([mode, bucket, nodes, edges])
}

function cloneLayout(layout: ContextLayout): ContextLayout {
  return {
    nodes: layout.nodes.map((node) => ({ ...node })),
    edges: layout.edges.map((edge) => ({
      ...edge,
      points: edge.points.map((point) => ({ ...point })),
      ...(edge.control ? { control: { ...edge.control } } : {}),
    })),
    width: layout.width,
    height: layout.height,
  }
}

function readCache(key: string): ContextLayout | null {
  const hit = layoutCache.get(key)
  if (!hit) return null
  layoutCache.delete(key)
  layoutCache.set(key, hit)
  return cloneLayout(hit)
}

function writeCache(key: string, layout: ContextLayout): void {
  if (layoutCache.has(key)) layoutCache.delete(key)
  else if (layoutCache.size >= LAYOUT_CACHE_LIMIT) {
    const oldest = layoutCache.keys().next().value
    if (oldest !== undefined) layoutCache.delete(oldest)
  }
  layoutCache.set(key, cloneLayout(layout))
}

function longestColumnSize(participants: readonly ContextParticipant[]): number {
  const counts = [0, 0, 0, 0, 0]
  for (const one of participants) {
    const column = one.indirect && one.role === 'external' ? INDIRECT_COLUMN : COLUMN_OF[one.role]
    counts[column]! += 1
  }
  return Math.max(1, ...counts)
}

function verticalCapacityOf(width: number): number {
  const spanX = Math.max((width > 0 ? width : 0) - MARGIN * 2, NODE_W)
  return Math.max(1, Math.floor((spanX + GAP_X) / (NODE_W + GAP_X)))
}

/** The zoom that shows the whole drawing in the room there is: the smaller of the room-to-drawing
    ratios, and never above one — a drawing that already fits is shown as it is drawn. */
export function fitOf(room: { width: number; height: number }, drawn: { width: number; height: number }): number {
  if (!(room.width > 0) || !(room.height > 0) || !(drawn.width > 0) || !(drawn.height > 0)) return 1
  return Math.min(1, room.width / drawn.width, room.height / drawn.height)
}

function gapSpanWidth(trackCount: number): number {
  if (trackCount <= 0) return GAP_X
  return Math.max(GAP_X, (trackCount - 1) * GAP_TRACK_STEP + 2 * GAP_TRACK_MARGIN)
}

function rowGapSpanHeight(trackCount: number): number {
  if (trackCount <= 0) return GAP_Y
  return Math.max(GAP_Y, (trackCount - 1) * ROW_TRACK_STEP + 2 * ROW_TRACK_MARGIN)
}

function allocatorAt(map: Map<number, LaneAllocator>, key: number, pad: number): LaneAllocator {
  let alloc = map.get(key)
  if (!alloc) {
    alloc = new LaneAllocator(pad)
    map.set(key, alloc)
  }
  return alloc
}

function riserX(node: ContextLayoutNode, turnIndex: number, total: number, preferRight: boolean): number {
  if (!preferRight) {
    const minX = node.x + 20
    const maxX = node.x + node.w - 20
    if (total <= 1) return (minX + maxX) / 2
    return minX + ((turnIndex + 1) / (total + 1)) * (maxX - minX)
  }
  const startX = node.x + node.w * 0.5 + node.w / 6
  const maxX = node.x + node.w - 14
  const step = total <= 1 ? 0 : Math.min(12, (maxX - startX) / (total - 1))
  return startX + turnIndex * step
}

/** Where each participant stands, and the joins between them as lines to draw. */
export function contextLayoutOf(participants: readonly ContextParticipant[], relations: readonly ContextRelation[]): ContextLayout {
  const key = cacheKeyOf('h', participants, relations, 0)
  const cached = readCache(key)
  if (cached) return cached

  const columns = orderedColumns(participants, relations)
  const columnIndexOf = new Map<string, number>()
  const rowIndexOf = new Map<string, number>()
  columns.forEach((column, col) =>
    column.forEach((one, row) => {
      columnIndexOf.set(one.id, col)
      rowIndexOf.set(one.id, row)
    }),
  )
  const maxRows = columns.reduce((max, column) => Math.max(max, column.length), 0)
  const known = relations.filter((relation) => columnIndexOf.has(relation.from) && columnIndexOf.has(relation.to))
  const lanes = lanesOf(known)

  const gapWidths = new Array<number>(columns.length + 1).fill(GAP_X)
  const rowGapHeights = new Array<number>(maxRows + 1).fill(GAP_Y)
  const forcedDetour = new Set<string>()

  const build = () => {
    const colX: number[] = []
    let cursorX = MARGIN + Math.max(0, gapWidths[0]! - GAP_X)
    for (let col = 0; col < columns.length; col++) {
      colX.push(cursorX)
      cursorX += NODE_W + gapWidths[col + 1]!
    }
    const rowY: number[] = []
    let cursorY = MARGIN
    for (let row = 0; row < maxRows; row++) {
      rowY.push(cursorY)
      cursorY += NODE_H + rowGapHeights[row + 1]!
    }

    const nodes: ContextLayoutNode[] = []
    columns.forEach((column, col) =>
      column.forEach((one, row) => {
        nodes.push({ id: one.id, x: colX[col]!, y: rowY[row]!, w: NODE_W, h: NODE_H })
      }),
    )

    const boxOf = new Map(nodes.map((node) => [node.id, node]))
    const othersOf = (edge: { from: string; to: string }) => nodes.filter((node) => node.id !== edge.from && node.id !== edge.to)
    const channelY = nodes.length === 0 ? 0 : Math.max(...nodes.map((node) => node.y + node.h)) + GAP_Y / 2

    // Spread anchors across each occupied (node, side) pair in target-row then lane order,
    // so parallel and reciprocal edges never share an anchor point or cross immediately out of a box.
    const anchor = new Map<string, { x: number; y: number }>()
    const sideGroups = new Map<string, { side: 'right' | 'left'; node: ContextLayoutNode; entries: { relation: ContextRelation; at: 'out' | 'in'; other: ContextLayoutNode; order: number }[] }>()
    known.forEach((relation, order) => {
      const from = boxOf.get(relation.from)!
      const to = boxOf.get(relation.to)!
      if (from.x === to.x) return
      const outSide: 'right' | 'left' = to.x > from.x ? 'right' : 'left'
      const inSide: 'right' | 'left' = outSide === 'right' ? 'left' : 'right'
      const push = (node: ContextLayoutNode, side: 'right' | 'left', at: 'out' | 'in', other: ContextLayoutNode) => {
        const gKey = `${node.id}|${side}`
        const entry = { relation, at, other, order }
        const group = sideGroups.get(gKey)
        if (group) group.entries.push(entry)
        else sideGroups.set(gKey, { side, node, entries: [entry] })
      }
      push(from, outSide, 'out', to)
      push(to, inSide, 'in', from)
    })
    for (const { side, node, entries } of sideGroups.values()) {
      const ordered = entries.toSorted(
        (first, second) =>
          first.other.y - second.other.y ||
          lanes.get(first.relation.id)! - lanes.get(second.relation.id)! ||
          first.order - second.order,
      )
      ordered.forEach((entry, index) => {
        anchor.set(`${entry.relation.id}|${entry.at}`, {
          x: side === 'right' ? node.x + node.w : node.x,
          y: node.y + ((index + 1) / (ordered.length + 1)) * node.h,
        })
      })
    }

    const gapAllocators = new Map<number, LaneAllocator>()
    const rowGapAllocators = new Map<number, LaneAllocator>()
    const bottomChannel = new LaneAllocator(CHANNEL_SPAN_PAD)

    const gapTrackX = (gapIndex: number, track: number): number => {
      const gapLeft = gapIndex === 0 ? colX[0]! - gapWidths[0]! : colX[gapIndex - 1]! + NODE_W
      return gapLeft + GAP_TRACK_MARGIN + track * GAP_TRACK_STEP
    }

    const stubTrackY = (rowGapIndex: number, track: number): number => {
      const gapTop = rowGapIndex === 0 ? rowY[0]! - rowGapHeights[0]! : rowY[rowGapIndex - 1]! + NODE_H
      return gapTop + ROW_TRACK_MARGIN + track * ROW_TRACK_STEP
    }

    // First classify same-column detours so riser spacing per box edge is known upfront.
    const sameColDetours = known.filter((relation) => {
      const from = boxOf.get(relation.from)!
      const to = boxOf.get(relation.to)!
      if (from.x !== to.x) return false
      if (forcedDetour.has(relation.id)) return true
      const down = from.y < to.y
      const straight = [
        { x: from.x + from.w / 2, y: down ? from.y + from.h : from.y },
        { x: to.x + to.w / 2, y: down ? to.y : to.y + to.h },
      ]
      const lane = lanes.get(relation.id)!
      return edgeMeetsAny(othersOf(relation), straight[0]!, straight[1]!, lane)
    })
    const sameColDetourIds = new Set(sameColDetours.map((relation) => relation.id))
    const edgeRiserCounts = new Map<string, number>()
    const edgeRiserTurns = new Map<string, number>()
    for (const relation of sameColDetours) {
      const from = boxOf.get(relation.from)!
      const to = boxOf.get(relation.to)!
      const down = from.y < to.y
      const outKey = `${relation.from}|${down ? 'foot' : 'head'}`
      const inKey = `${relation.to}|${down ? 'head' : 'foot'}`
      edgeRiserCounts.set(outKey, (edgeRiserCounts.get(outKey) ?? 0) + 1)
      edgeRiserCounts.set(inKey, (edgeRiserCounts.get(inKey) ?? 0) + 1)
    }

    const edges: ContextLayoutEdge[] = known.map((relation) => {
      const from = boxOf.get(relation.from)!
      const to = boxOf.get(relation.to)!
      const fromCol = columnIndexOf.get(relation.from)!
      const toCol = columnIndexOf.get(relation.to)!
      const fromRow = rowIndexOf.get(relation.from)!
      const toRow = rowIndexOf.get(relation.to)!
      const lane = lanes.get(relation.id)!
      const others = othersOf(relation)

      if (fromCol === toCol) {
        const down = from.y < to.y
        const straight = [
          { x: from.x + from.w / 2, y: down ? from.y + from.h : from.y },
          { x: to.x + to.w / 2, y: down ? to.y : to.y + to.h },
        ]
        if (!sameColDetourIds.has(relation.id)) {
          return directEdge(relation, straight, lane)
        }
        const outEdgeKey = `${relation.from}|${down ? 'foot' : 'head'}`
        const inEdgeKey = `${relation.to}|${down ? 'head' : 'foot'}`
        const outTurn = turn(edgeRiserTurns, outEdgeKey)
        const inTurn = turn(edgeRiserTurns, inEdgeKey)
        const outX = riserX(from, outTurn, edgeRiserCounts.get(outEdgeKey)!, true)
        const inX = riserX(to, inTurn, edgeRiserCounts.get(inEdgeKey)!, true)
        const sideGap = fromCol + 1
        const outRowGap = down ? fromRow + 1 : fromRow
        const inRowGap = down ? toRow : toRow + 1
        const stubOutTrack = allocatorAt(rowGapAllocators, outRowGap, ROW_TRACK_PAD).alloc(outX, colX[fromCol]! + NODE_W + GAP_TRACK_MARGIN)
        const stubInTrack = allocatorAt(rowGapAllocators, inRowGap, ROW_TRACK_PAD).alloc(inX, colX[toCol]! + NODE_W + GAP_TRACK_MARGIN)
        const outY = stubTrackY(outRowGap, stubOutTrack)
        const inY = stubTrackY(inRowGap, stubInTrack)
        const sideTrack = allocatorAt(gapAllocators, sideGap, GAP_TRACK_PAD).alloc(outY, inY)
        const channel = gapTrackX(sideGap, sideTrack)
        return asEdge(relation, [
          { x: outX, y: straight[0]!.y },
          { x: outX, y: outY },
          { x: channel, y: outY },
          { x: channel, y: inY },
          { x: inX, y: inY },
          { x: inX, y: straight[1]!.y },
        ])
      }

      const leave = anchor.get(`${relation.id}|out`)!
      const land = anchor.get(`${relation.id}|in`)!
      if (!forcedDetour.has(relation.id) && !edgeMeetsAny(others, leave, land, lane)) {
        return directEdge(relation, [leave, land], lane)
      }

      const goingRight = fromCol < toCol
      const outGap = goingRight ? fromCol + 1 : fromCol
      const inGap = goingRight ? toCol : toCol + 1
      const roughOutX = gapTrackX(outGap, 0)
      const roughInX = gapTrackX(inGap, 0)
      const bottomLane = bottomChannel.alloc(roughOutX, roughInX)
      const y = channelY + 16 + bottomLane * CHANNEL_STEP
      const outTrack = allocatorAt(gapAllocators, outGap, GAP_TRACK_PAD).alloc(leave.y, y)
      const inTrack = allocatorAt(gapAllocators, inGap, GAP_TRACK_PAD).alloc(land.y, y)
      const out = { x: gapTrackX(outGap, outTrack), y: leave.y }
      const into = { x: gapTrackX(inGap, inTrack), y: land.y }
      return asEdge(relation, [leave, out, { x: out.x, y }, { x: into.x, y }, into, land])
    })

    return { nodes, edges, gapAllocators, rowGapAllocators }
  }

  let built = build()
  // If any column gap or inter-row gap needed extra tracks, widen it and re-verify direct edges.
  for (let round = 0; round < 3; round++) {
    let changed = false
    for (const [gap, alloc] of built.gapAllocators) {
      const needed = gapSpanWidth(alloc.count)
      if (gap < gapWidths.length && needed > gapWidths[gap]!) {
        gapWidths[gap] = needed
        changed = true
      }
    }
    for (const [rowGap, alloc] of built.rowGapAllocators) {
      const needed = rowGapSpanHeight(alloc.count)
      if (rowGap < rowGapHeights.length && needed > rowGapHeights[rowGap]!) {
        rowGapHeights[rowGap] = needed
        changed = true
      }
    }
    if (!changed) break
    built = build()
    let newlyBlocked = false
    for (const edge of built.edges) {
      if (edge.points.length !== 2) continue
      const others = built.nodes.filter((node) => node.id !== edge.from && node.id !== edge.to)
      if (edgeMeetsAny(others, edge.points[0]!, edge.points[1]!, lanes.get(edge.id)!)) {
        forcedDetour.add(edge.id)
        newlyBlocked = true
      }
    }
    if (newlyBlocked) built = build()
  }

  const { nodes, edges } = built
  settle(nodes, edges)
  const drawn = drawnBounds(nodes, edges)
  const width = Math.max(0, ...drawn.xs) + MARGIN
  const height = Math.max(0, ...drawn.ys) + MARGIN
  const result = { nodes, edges, width, height }
  writeCache(key, result)
  return result
}

// Bidirectional barycenter ordering sweep with stable tie-breaking and crossing minimization.
function orderedColumns(participants: readonly ContextParticipant[], relations: readonly ContextRelation[]) {
  const columns: ContextParticipant[][] = [[], [], [], [], []]
  for (const one of participants) {
    const column = one.indirect && one.role === 'external' ? INDIRECT_COLUMN : COLUMN_OF[one.role]
    columns[column]!.push(one)
  }
  const active = columns.filter((column) => column.length > 0)
  if (active.length <= 1) return active

  const columnOf = new Map<string, number>()
  active.forEach((column, col) => {
    for (const one of column) columnOf.set(one.id, col)
  })

  const neighbours = new Map<string, string[]>()
  const seen = new Map<string, Set<string>>()
  for (const one of participants) {
    neighbours.set(one.id, [])
    seen.set(one.id, new Set())
  }
  const crossRelations: ContextRelation[] = []
  for (const relation of relations) {
    const fromCol = columnOf.get(relation.from)
    const toCol = columnOf.get(relation.to)
    if (fromCol === undefined || toCol === undefined || fromCol === toCol) continue
    crossRelations.push(relation)
    if (!seen.get(relation.from)!.has(relation.to)) {
      seen.get(relation.from)!.add(relation.to)
      neighbours.get(relation.from)!.push(relation.to)
    }
    if (!seen.get(relation.to)!.has(relation.from)) {
      seen.get(relation.to)!.add(relation.from)
      neighbours.get(relation.to)!.push(relation.from)
    }
  }
  if (crossRelations.length === 0) return active

  const currentNormPos = () => {
    const pos = new Map<string, number>()
    for (const column of active) {
      column.forEach((one, index) => pos.set(one.id, (index + 0.5) / column.length))
    }
    return pos
  }

  const measure = () => {
    const pos = currentNormPos()
    let crossings = 0
    let span = 0
    for (let i = 0; i < crossRelations.length; i++) {
      const e1 = crossRelations[i]!
      const c1a = columnOf.get(e1.from)!
      const c1b = columnOf.get(e1.to)!
      const l1 = Math.min(c1a, c1b)
      const r1 = Math.max(c1a, c1b)
      const u1 = c1a < c1b ? pos.get(e1.from)! : pos.get(e1.to)!
      const v1 = c1a < c1b ? pos.get(e1.to)! : pos.get(e1.from)!
      span += Math.abs(u1 - v1)
      for (let j = i + 1; j < crossRelations.length; j++) {
        const e2 = crossRelations[j]!
        const c2a = columnOf.get(e2.from)!
        const c2b = columnOf.get(e2.to)!
        const l2 = Math.min(c2a, c2b)
        const r2 = Math.max(c2a, c2b)
        if (l1 !== l2 || r1 !== r2) continue
        const u2 = c2a < c2b ? pos.get(e2.from)! : pos.get(e2.to)!
        const v2 = c2a < c2b ? pos.get(e2.to)! : pos.get(e2.from)!
        if ((u1 - u2) * (v1 - v2) < 0) crossings += 1
      }
    }
    return { crossings, span }
  }

  const sweepColumn = (col: number, dir: 1 | -1): boolean => {
    const column = active[col]!
    if (column.length <= 1) return false
    const pos = currentNormPos()
    const scored = column.map((one, index) => {
      const ranks: number[] = []
      for (const otherId of neighbours.get(one.id)!) {
        const otherCol = columnOf.get(otherId)!
        if ((dir > 0 && otherCol < col) || (dir < 0 && otherCol > col)) {
          ranks.push(pos.get(otherId)!)
        }
      }
      const score = ranks.length > 0 ? ranks.reduce((a, b) => a + b, 0) / ranks.length : (index + 0.5) / column.length
      return { one, index, score }
    })
    scored.sort((a, b) => a.score - b.score || a.index - b.index)
    let changed = false
    for (let i = 0; i < column.length; i++) {
      if (column[i] !== scored[i]!.one) changed = true
      column[i] = scored[i]!.one
    }
    return changed
  }

  let best = active.map((column) => [...column])
  let bestScore = measure()

  const consider = () => {
    const score = measure()
    if (score.crossings < bestScore.crossings || (score.crossings === bestScore.crossings && score.span < bestScore.span - 1e-9)) {
      bestScore = score
      best = active.map((column) => [...column])
    }
  }

  for (let round = 0; round < MAX_ORDER_SWEEPS; round++) {
    let changed = false
    for (let col = 1; col < active.length; col++) {
      if (sweepColumn(col, 1)) changed = true
    }
    consider()
    for (let col = active.length - 2; col >= 0; col--) {
      if (sweepColumn(col, -1)) changed = true
    }
    consider()
    if (!changed) break
  }

  return best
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

/** Every place the drawing puts ink: the boxes, each join's stretches, and the bulge of its curve. */
function drawnBounds(nodes: readonly ContextLayoutNode[], edges: readonly ContextLayoutEdge[]) {
  const xs: number[] = []
  const ys: number[] = []
  for (const node of nodes) {
    xs.push(node.x, node.x + node.w)
    ys.push(node.y, node.y + node.h)
  }
  for (const edge of edges) {
    for (const point of edge.points) {
      xs.push(point.x)
      ys.push(point.y)
    }
    if (edge.control) {
      xs.push(edge.control.x)
      ys.push(edge.control.y)
    }
  }
  return { xs, ys }
}

/** Moves the whole drawing by what its routed points lack, so nothing sits nearer than the margin to
    the sheet's top or left, and a size taken after covers everything drawn. */
function settle(nodes: ContextLayoutNode[], edges: ContextLayoutEdge[]): void {
  const before = drawnBounds(nodes, edges)
  const moveX = Math.max(0, MARGIN - Math.min(...before.xs))
  const moveY = Math.max(0, MARGIN - Math.min(...before.ys))
  if (!moveX && !moveY) return
  for (const node of nodes) {
    node.x += moveX
    node.y += moveY
  }
  for (const edge of edges) {
    for (const point of edge.points) {
      point.x += moveX
      point.y += moveY
    }
    if (edge.control) {
      edge.control.x += moveX
      edge.control.y += moveY
    }
  }
}

type Points = ContextLayoutEdge['points']

function asEdge({ id, from, to }: ContextRelation, points: Points): ContextLayoutEdge {
  return { id, from, to, points }
}

function directControl(a: { x: number; y: number }, b: { x: number; y: number }, lane: number): { x: number; y: number } | undefined {
  if (!lane) return undefined
  const forward = a.x < b.x || (a.x === b.x && a.y <= b.y)
  const dx = forward ? b.x - a.x : a.x - b.x
  const dy = forward ? b.y - a.y : a.y - b.y
  const span = Math.hypot(dx, dy)
  const offset = 2 * lane
  if (span === 0) return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 + offset }
  // Offset along the canonical unit normal so reversing an edge never flips its lane and
  // diagonal reciprocal pairs separate by the full lane width instead of sliding along the chord.
  return {
    x: (a.x + b.x) / 2 + (-dy / span) * offset,
    y: (a.y + b.y) / 2 + (dx / span) * offset,
  }
}

function directEdge(relation: ContextRelation, points: Points, lane: number) {
  const edge = asEdge(relation, points)
  const control = directControl(points[0]!, points[1]!, lane)
  if (control) edge.control = control
  return edge
}

/** Whether the straight line between two points enters the open interior of a box (exact Liang–Barsky clipping). */
function segmentMeets(box: ContextLayoutNode, first: { x: number; y: number }, last: { x: number; y: number }): boolean {
  const dx = last.x - first.x
  const dy = last.y - first.y
  const checks: [number, number][] = [
    [-dx, first.x - box.x],
    [dx, box.x + box.w - first.x],
    [-dy, first.y - box.y],
    [dy, box.y + box.h - first.y],
  ]
  let t0 = 0
  let t1 = 1
  for (const [p, q] of checks) {
    if (p === 0) {
      if (q <= 0) return false
      continue
    }
    const r = q / p
    if (p < 0) {
      if (r >= t1) return false
      if (r > t0) t0 = r
    } else {
      if (r <= t0) return false
      if (r < t1) t1 = r
    }
  }
  return t0 < t1
}

function quadAt(a: number, b: number, c: number, t: number): number {
  const mt = 1 - t
  return mt * mt * a + 2 * mt * t * b + t * t * c
}

function pushQuadraticRoots(ts: number[], p0: number, c: number, p1: number, target: number): void {
  const a = p0 - 2 * c + p1
  const b = 2 * (c - p0)
  const d = p0 - target
  if (Math.abs(a) < 1e-12) {
    if (Math.abs(b) > 1e-12) {
      const t = -d / b
      if (t > 0 && t < 1) ts.push(t)
    }
    return
  }
  const disc = b * b - 4 * a * d
  if (disc < 0) return
  const root = Math.sqrt(disc)
  const t1 = (-b - root) / (2 * a)
  const t2 = (-b + root) / (2 * a)
  if (t1 > 0 && t1 < 1) ts.push(t1)
  if (t2 > 0 && t2 < 1 && t2 !== t1) ts.push(t2)
}

/** Whether a quadratic Bezier curve enters the open interior of a box (exact root-partition check). */
function quadBezierMeets(box: ContextLayoutNode, p0: { x: number; y: number }, c: { x: number; y: number }, p1: { x: number; y: number }): boolean {
  const minX = box.x
  const maxX = box.x + box.w
  const minY = box.y
  const maxY = box.y + box.h
  if (Math.max(p0.x, c.x, p1.x) <= minX || Math.min(p0.x, c.x, p1.x) >= maxX) return false
  if (Math.max(p0.y, c.y, p1.y) <= minY || Math.min(p0.y, c.y, p1.y) >= maxY) return false

  const strictlyIn = (x: number, y: number) => x > minX && x < maxX && y > minY && y < maxY
  if (strictlyIn(p0.x, p0.y) || strictlyIn(p1.x, p1.y)) return true
  if (strictlyIn(quadAt(p0.x, c.x, p1.x, 0.5), quadAt(p0.y, c.y, p1.y, 0.5))) return true

  const ts = [0, 1]
  pushQuadraticRoots(ts, p0.x, c.x, p1.x, minX)
  pushQuadraticRoots(ts, p0.x, c.x, p1.x, maxX)
  pushQuadraticRoots(ts, p0.y, c.y, p1.y, minY)
  pushQuadraticRoots(ts, p0.y, c.y, p1.y, maxY)
  ts.sort((first, second) => first - second)
  for (let i = 1; i < ts.length; i++) {
    if (ts[i]! <= ts[i - 1]!) continue
    const mid = (ts[i - 1]! + ts[i]!) / 2
    if (strictlyIn(quadAt(p0.x, c.x, p1.x, mid), quadAt(p0.y, c.y, p1.y, mid))) return true
  }
  return false
}

function edgeMeetsAny(
  others: readonly ContextLayoutNode[],
  first: { x: number; y: number },
  last: { x: number; y: number },
  lane: number,
): boolean {
  const control = directControl(first, last, lane)
  return others.some((node) => segmentMeets(node, first, last) || (control !== undefined && quadBezierMeets(node, first, control, last)))
}

export type ContextLayoutVertical = ContextLayout

/**
 * The same participants and joins, stood in rows one under another so a narrow page reads them
 * without shrinking anything: each row wraps at the width it is given, and a join runs from the
 * box above to the box below (or across, when two boxes share a row).
 */
export function contextLayoutVerticalOf(participants: readonly ContextParticipant[], relations: readonly ContextRelation[], width: number): ContextLayoutVertical {
  const maxPerRow = verticalCapacityOf(width)
  const bucket = Math.min(maxPerRow, longestColumnSize(participants))
  const key = cacheKeyOf('v', participants, relations, bucket)
  const cached = readCache(key)
  if (cached) return cached

  const rows: ContextParticipant[][] = []
  for (const group of orderedColumns(participants, relations)) {
    for (let at = 0; at < group.length; at += maxPerRow) {
      rows.push(group.slice(at, at + maxPerRow))
    }
  }
  const rowIndexOf = new Map<string, number>()
  const colInRowOf = new Map<string, number>()
  rows.forEach((row, rowIndex) =>
    row.forEach((one, colInRow) => {
      rowIndexOf.set(one.id, rowIndex)
      colInRowOf.set(one.id, colInRow)
    }),
  )
  const known = relations.filter((relation) => rowIndexOf.has(relation.from) && rowIndexOf.has(relation.to))
  const lanes = lanesOf(known)

  const rowGapHeights = new Array<number>(rows.length + 1).fill(GAP_Y)
  const forcedDetour = new Set<string>()

  const build = () => {
    const rowY: number[] = []
    let cursorY = MARGIN
    for (let row = 0; row < rows.length; row++) {
      rowY.push(cursorY)
      cursorY += NODE_H + rowGapHeights[row + 1]!
    }

    const nodes: ContextLayoutNode[] = []
    rows.forEach((row, rowIndex) =>
      row.forEach((one, colInRow) => {
        nodes.push({ id: one.id, x: MARGIN + colInRow * (NODE_W + GAP_X), y: rowY[rowIndex]!, w: NODE_W, h: NODE_H })
      }),
    )

    const boxOf = new Map(nodes.map((node) => [node.id, node]))
    const othersOf = (edge: { from: string; to: string }) => nodes.filter((node) => node.id !== edge.from && node.id !== edge.to)
    const channelX = nodes.length === 0 ? 0 : Math.max(...nodes.map((node) => node.x + node.w)) + 24

    // Pre-classify detours so riser spacing on each box's top/bottom edge avoids shared anchor points.
    const sameRowSkipIds = new Set<string>()
    const crossRowDetourIds = new Set<string>()
    const edgeRiserCounts = new Map<string, number>()
    const edgeRiserTurns = new Map<string, number>()

    for (const relation of known) {
      const from = boxOf.get(relation.from)!
      const to = boxOf.get(relation.to)!
      const fromRow = rowIndexOf.get(relation.from)!
      const toRow = rowIndexOf.get(relation.to)!
      const lane = lanes.get(relation.id)!
      const others = othersOf(relation)

      if (fromRow === toRow) {
        const right = to.x > from.x
        const straight = [
          { x: right ? from.x + from.w : from.x, y: from.y + NODE_H / 2 },
          { x: right ? to.x : to.x + to.w, y: to.y + NODE_H / 2 },
        ]
        if (forcedDetour.has(relation.id) || edgeMeetsAny(others, straight[0]!, straight[1]!, lane)) {
          sameRowSkipIds.add(relation.id)
          const outKey = `${relation.from}|foot`
          const inKey = `${relation.to}|foot`
          edgeRiserCounts.set(outKey, (edgeRiserCounts.get(outKey) ?? 0) + 1)
          edgeRiserCounts.set(inKey, (edgeRiserCounts.get(inKey) ?? 0) + 1)
        }
        continue
      }

      const down = fromRow < toRow
      const straight = [
        { x: from.x + from.w / 2, y: down ? from.y + from.h : from.y },
        { x: to.x + to.w / 2, y: down ? to.y : to.y + to.h },
      ]
      if (forcedDetour.has(relation.id) || edgeMeetsAny(others, straight[0]!, straight[1]!, lane)) {
        crossRowDetourIds.add(relation.id)
        const outKey = `${relation.from}|${down ? 'foot' : 'head'}`
        const inKey = `${relation.to}|${down ? 'head' : 'foot'}`
        edgeRiserCounts.set(outKey, (edgeRiserCounts.get(outKey) ?? 0) + 1)
        edgeRiserCounts.set(inKey, (edgeRiserCounts.get(inKey) ?? 0) + 1)
      }
    }

    const rightGutter = new LaneAllocator(CHANNEL_SPAN_PAD)
    const rowGapAllocators = new Map<number, LaneAllocator>()
    const trackY = (rowGapIndex: number, track: number): number => {
      const gapTop = rowGapIndex === 0 ? rowY[0]! - rowGapHeights[0]! : rowY[rowGapIndex - 1]! + NODE_H
      return gapTop + ROW_TRACK_MARGIN + track * ROW_TRACK_STEP
    }

    const edges: ContextLayoutEdge[] = known.map((relation) => {
      const from = boxOf.get(relation.from)!
      const to = boxOf.get(relation.to)!
      const fromRow = rowIndexOf.get(relation.from)!
      const toRow = rowIndexOf.get(relation.to)!
      const lane = lanes.get(relation.id)!

      if (fromRow === toRow) {
        if (!sameRowSkipIds.has(relation.id)) {
          const right = to.x > from.x
          return directEdge(
            relation,
            [
              { x: right ? from.x + from.w : from.x, y: from.y + NODE_H / 2 },
              { x: right ? to.x : to.x + to.w, y: to.y + NODE_H / 2 },
            ],
            lane,
          )
        }
        const outKey = `${relation.from}|foot`
        const inKey = `${relation.to}|foot`
        const outX = riserX(from, turn(edgeRiserTurns, outKey), edgeRiserCounts.get(outKey)!, false)
        const inX = riserX(to, turn(edgeRiserTurns, inKey), edgeRiserCounts.get(inKey)!, false)
        const gapRow = fromRow + 1
        const skipTrack = allocatorAt(rowGapAllocators, gapRow, ROW_TRACK_PAD).alloc(outX, inX)
        const y = trackY(gapRow, skipTrack)
        return asEdge(relation, [
          { x: outX, y: from.y + from.h },
          { x: outX, y },
          { x: inX, y },
          { x: inX, y: to.y + to.h },
        ])
      }

      const down = fromRow < toRow
      const straight = [
        { x: from.x + from.w / 2, y: down ? from.y + from.h : from.y },
        { x: to.x + to.w / 2, y: down ? to.y : to.y + to.h },
      ]
      if (!crossRowDetourIds.has(relation.id)) {
        return directEdge(relation, straight, lane)
      }
      const outKey = `${relation.from}|${down ? 'foot' : 'head'}`
      const inKey = `${relation.to}|${down ? 'head' : 'foot'}`
      const outX = riserX(from, turn(edgeRiserTurns, outKey), edgeRiserCounts.get(outKey)!, true)
      const inX = riserX(to, turn(edgeRiserTurns, inKey), edgeRiserCounts.get(inKey)!, true)
      const outGapRow = down ? fromRow + 1 : fromRow
      const inGapRow = down ? toRow : toRow + 1
      const gutterLane = rightGutter.alloc(straight[0]!.y, straight[1]!.y)
      const run = channelX + gutterLane * CHANNEL_STEP
      const outTrack = allocatorAt(rowGapAllocators, outGapRow, ROW_TRACK_PAD).alloc(outX, run)
      const inTrack = allocatorAt(rowGapAllocators, inGapRow, ROW_TRACK_PAD).alloc(inX, run)
      const outY = trackY(outGapRow, outTrack)
      const inY = trackY(inGapRow, inTrack)
      return asEdge(relation, [
        { x: outX, y: straight[0]!.y },
        { x: outX, y: outY },
        { x: run, y: outY },
        { x: run, y: inY },
        { x: inX, y: inY },
        { x: inX, y: straight[1]!.y },
      ])
    })

    return { nodes, edges, channelX, rowGapAllocators }
  }

  let built = build()
  for (let round = 0; round < 3; round++) {
    let changed = false
    for (const [rowGap, alloc] of built.rowGapAllocators) {
      const needed = rowGapSpanHeight(alloc.count)
      if (rowGap < rowGapHeights.length && needed > rowGapHeights[rowGap]!) {
        rowGapHeights[rowGap] = needed
        changed = true
      }
    }
    if (!changed) break
    built = build()
    let newlyBlocked = false
    for (const edge of built.edges) {
      if (edge.points.length !== 2) continue
      const others = built.nodes.filter((node) => node.id !== edge.from && node.id !== edge.to)
      if (edgeMeetsAny(others, edge.points[0]!, edge.points[1]!, lanes.get(edge.id)!)) {
        forcedDetour.add(edge.id)
        newlyBlocked = true
      }
    }
    if (newlyBlocked) built = build()
  }

  const { nodes, edges, channelX } = built
  settle(nodes, edges)
  const drawn = drawnBounds(nodes, edges)
  const width_ = Math.max(channelX, ...drawn.xs) + MARGIN
  const height = nodes.length === 0 ? 0 : Math.max(0, ...drawn.ys) + MARGIN
  const result = { nodes, edges, width: width_, height }
  writeCache(key, result)
  return result
}
