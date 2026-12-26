import { type ContextParticipant, type ContextRelation } from './systemOverview.ts'
import {
  NODE_W, NODE_H, GAP_X, GAP_Y, MARGIN,
  GAP_TRACK_STEP, GAP_TRACK_MARGIN, GAP_TRACK_PAD, CHANNEL_STEP, CHANNEL_SPAN_PAD,
  ROW_TRACK_STEP, ROW_TRACK_MARGIN, ROW_TRACK_PAD, type ContextLayoutNode, type ContextLayoutEdge,
  type ContextLayout, LaneAllocator, cacheKeyOf, readCache, writeCache,
  gapSpanWidth, rowGapSpanHeight, allocatorAt, riserX, lanesOf,
  turn, drawnBounds, settle, asEdge, directEdge,
  edgeMeetsAny,
} from './overviewGeometry.ts'
import { orderedColumns } from './overviewColumns.ts'
export { fitOf, type ContextLayout, type ContextLayoutNode, type ContextLayoutEdge } from './overviewGeometry.ts'
export { contextLayoutVerticalOf, type ContextLayoutVertical } from './overviewVertical.ts'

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
