import { type ContextParticipant, type ContextRelation } from './systemOverview.ts'
import {
  NODE_W, NODE_H, GAP_X, GAP_Y, MARGIN,
  CHANNEL_STEP, CHANNEL_SPAN_PAD, ROW_TRACK_STEP, ROW_TRACK_MARGIN, ROW_TRACK_PAD,
  type ContextLayoutNode, type ContextLayoutEdge, type ContextLayout, LaneAllocator, cacheKeyOf,
  readCache, writeCache, longestColumnSize, verticalCapacityOf, rowGapSpanHeight,
  allocatorAt, riserX, lanesOf, turn, drawnBounds,
  settle, asEdge, directEdge, edgeMeetsAny,
} from './overviewGeometry.ts'
import { orderedColumns } from './overviewColumns.ts'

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
