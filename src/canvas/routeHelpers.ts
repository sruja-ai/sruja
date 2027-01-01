import { Position } from '@xyflow/react'
import { attachToOutline } from '../model/blockOutline.ts'
import type { Rect } from '../model/groups.ts'
import type { Point } from '../model/ops.ts'
import { manualAnchor } from './manualRouting.ts'
import { anchorOn, clamp, CORNER, LINK_GAP, pieces, sideways, spot, STUB, touching } from './routeGeometry.ts'
import type { Anchor, Box, Shape } from './routeGeometry.ts'
import type { Link, Route } from './routing.ts'
import type { AttachedLine } from './routeAround.ts'

/** How round the corner of a connection is. */
export const RADIUS = 14

/** How far a block joined to itself loops out of its edge. */
export const LOOP = 36

/**
 * The words on a connection: how they are sized, and how they keep clear of what is around them. Their size is repeated in
 * tokens.css, and a test holds the two together. Where the line has not the room for them on one line they are set on as
 * many as `mostLines`, and keep `fromBlock` from a block where there is the room for that.
 */
export const WORDS = { size: 11.5, height: 18, padding: 8, fromStart: 6, fromArrow: 20, beside: 4, fromBlock: 4, mostLines: 3 }
/** The badge that says how many open questions there are about a connection: how wide it is, and how far from the words on the same connection. */
export const BADGE = { size: 18, gap: 4 }
/** The point where an attachment is, without the side of the block it is on. */
export const bare = (at: Point): Point => ({ x: at.x, y: at.y })

/** A number for a path: rounded, and without a trailing ".0". */
export const n = (value: number): string => String(Math.round(value * 100) / 100)

export const distance = (from: Point, to: Point): number => Math.hypot(to.x - from.x, to.y - from.y)
/** The line of a connection through these corners, before its words are placed: with round corners, unless it asks for sharp ones. */
export function turned(link: Link, corners: readonly Point[]): Route {
  const points = corners.map(bare)
  return { d: trace(points, link.line === 'angled' ? 0 : RADIUS), points, label: null, lines: [], whole: true, badge: null }
}

/** The size of a box, before it is given a place. */
export type Size = { w: number; h: number }

/**
 * A place for a box with the words on a connection over the two blocks its line joins, where the line is one straight
 * stretch too narrow for them: above both blocks or under them, over the middle of the line, clear of the badge of a
 * block's questions, which stands over its corner. Nothing where the line is not one stretch, or where something already
 * stands in both places.
 */
export function overTheBlocks(size: Size, route: Route, ends: readonly [Shape, Shape], blocks: readonly Rect[], placed: readonly Rect[], lines: readonly Rect[]): Rect | null {
  const [first, second] = route.points
  if (!first || !second || route.points.length !== 2 || Math.abs(second.x - first.x) < Math.abs(second.y - first.y)) return null
  const x = (first.x + second.x) / 2 - size.w / 2
  const clearOfBadge = BADGE.size / 2 + WORDS.fromBlock
  const over: Rect = { ...size, x, y: Math.max(ends[0].y, ends[1].y) - clearOfBadge - size.h }
  const under: Rect = { ...size, x, y: Math.min(ends[0].y + ends[0].h, ends[1].y + ends[1].h) + clearOfBadge }
  const clear = (box: Rect) => !touching(box, blocks, WORDS.fromBlock) && !touching(box, placed, WORDS.fromBlock) && !touching(box, lines, 3)
  return clear(over) ? over : clear(under) ? under : null
}

/**
 * How long the longest stretch of a connection's line is where it runs sideways, so that the words on it are as wide as it
 * has room for. Nothing where it runs end-on: the words on such a stretch are as wide as the room beside it.
 */
export function sidewaysStretch(route: Route): number {
  const longest = longestFirst(route)[0]
  if (!longest) return 0
  const [from, to] = longest
  return Math.abs(to.x - from.x) >= Math.abs(to.y - from.y) ? distance(from, to) : 0
}

/** The side of a block that faces another along the longer of the two ways there, and the point on it where the two meet. */
export function port(shape: Box, other: Box): Anchor {
  const x = other.x + other.w / 2 - (shape.x + shape.w / 2)
  const y = other.y + other.h / 2 - (shape.y + shape.h / 2)
  const side = Math.abs(x) >= Math.abs(y) ? (x < 0 ? Position.Left : Position.Right) : y < 0 ? Position.Top : Position.Bottom
  return anchorOn(shape, side, other)
}

export type Attached = AttachedLine & { link: Link; pinFrom?: boolean; pinTo?: boolean }

/**
 * The ends of the connections that are drawn, each at the anchor it attaches at, with the room
 * their edges need given: connections that would run along one stretch draw from their own
 * places, so the anchors are where the lines are drawn from and the only places a badge can
 * hang. A connection whose block is missing, has no size, or runs into itself is left out; the
 * caller draws such a one as it can. Manual anchors stay pinned where the user placed them.
 */
export function attach(shapes: readonly Shape[], links: readonly Link[]): Attached[] {
  const byId = new Map(shapes.map((shape) => [shape.id, shape] as const))
  const live: Attached[] = []
  for (const link of links) {
    const from = byId.get(link.from)
    const to = byId.get(link.to)
    // A block that is not there, or that has no size yet, has nothing for a connection to attach to.
    if (!from || !to || from.w <= 0 || from.h <= 0 || to.w <= 0 || to.h <= 0 || from === to) continue
    const a = link.manual?.from ? manualAnchor(from, link.manual.from) : port(from, to)
    const b = link.manual?.to ? manualAnchor(to, link.manual.to) : port(to, from)
    live.push({ link, from, to, a, b, pinFrom: Boolean(link.manual?.from), pinTo: Boolean(link.manual?.to) })
  }
  giveRoom(live)
  return live
}

/**
 * Gives the connections that leave or arrive at the same edge of a block a point each, by moving
 * automatic points apart where they are closer than a link's width. Manually pinned anchors keep
 * their exact positions.
 */
export function giveRoom(live: readonly Attached[]): void {
  const edges = new Map<string, { shape: Shape; anchors: { anchor: Anchor; pinned: boolean }[] }>()
  for (const { from, to, a, b, pinFrom, pinTo } of live) {
    for (const [shape, anchor, pinned] of [
      [from, a, Boolean(pinFrom)],
      [to, b, Boolean(pinTo)],
    ] as const) {
      const key = `${shape.id}:${anchor.side}`
      const edge = edges.get(key) ?? { shape, anchors: [] }
      edge.anchors.push({ anchor, pinned })
      edges.set(key, edge)
    }
  }

  for (const { shape, anchors } of edges.values()) {
    if (anchors.length < 2) continue
    const auto = anchors.filter((item) => !item.pinned)
    if (auto.length === 0) continue
    const across = sideways(anchors[0]!.anchor.side)
    const start = (across ? shape.y : shape.x) + CORNER
    const end = start + (across ? shape.h : shape.w) - 2 * CORNER
    const places = spreadOut(anchors.map((item) => (across ? item.anchor.y : item.anchor.x)), start, end)
    anchors.forEach((item, index) => {
      // Never shift an anchor that the user explicitly pinned.
      if (item.pinned) return
      if (across) item.anchor.y = places[index]!
      else item.anchor.x = places[index]!
    })
  }
}

/** The straight stretch in the middle of a connection that turns, which can be moved sideways into a lane of its own. */
export type Stretch = { axis: 'x' | 'y'; at: number; from: number; to: number; room: [number, number] }

/** A connection that turns: the corners of its line for a given lane, and the stretch that runs in it. */
export type Turn = { stretch: Stretch; corners: (lane: number) => Point[] }

/**
 * How a connection turns between the two points it attaches at. It runs straight out of each
 * block a little way, then across to the row of the other, and so into it. Nothing is returned
 * when the two points are within a link's width of each other, or when there is no room between
 * the blocks to turn in: the connection is then one straight line.
 */
export function turnOut(a: Anchor, b: Anchor): Turn | undefined {
  // A connection leaves a block either sideways or end-on, and arrives at the other the same way.
  const across = sideways(a.side)
  const along: 'x' | 'y' = across ? 'x' : 'y'
  const over: 'x' | 'y' = across ? 'y' : 'x'
  const ahead = a.side === Position.Right || a.side === Position.Bottom ? 1 : -1
  const reach = (b[along] - a[along]) * ahead
  if (Math.abs(a[over] - b[over]) <= LINK_GAP || reach <= 0) return undefined

  const keep = Math.min(STUB, reach / 2)
  return {
    stretch: {
      axis: across ? 'x' : 'y',
      at: (a[along] + b[along]) / 2,
      from: Math.min(a[over], b[over]),
      to: Math.max(a[over], b[over]),
      room: ahead > 0 ? [a[along] + keep, b[along] - keep] : [b[along] + keep, a[along] - keep],
    },
    corners: (lane: number) => [a, spot(along, lane, a[over]), spot(along, lane, b[over]), b],
  }
}

/**
 * Moves the middle stretches of connections that would run along the same line into lanes of their
 * own. Two stretches are in each other's way when they run the same way, this close side by side,
 * and over some of the same ground; those are spread evenly about where their middles were.
 */
export function intoLanes(stretches: Stretch[]): void {
  // Which stretches run together, found by joining each to the next it is in the way of.
  const together = stretches.map((_stretch, index) => index)
  const root = (at: number): number => {
    while (together[at] !== at) {
      together[at] = together[together[at]!]!
      at = together[at]!
    }
    return at
  }
  stretches.forEach((a, first) => {
    stretches.forEach((b, second) => {
      if (second > first && a.axis === b.axis && Math.abs(a.at - b.at) < LINK_GAP && a.from < b.to + LINK_GAP && b.from < a.to + LINK_GAP) {
        together[root(first)] = root(second)
      }
    })
  })

  const groups = new Map<number, Stretch[]>()
  stretches.forEach((stretch, index) => {
    const group = groups.get(root(index)) ?? []
    group.push(stretch)
    groups.set(root(index), group)
  })
  for (const group of groups.values()) {
    if (group.length < 2) continue
    const sorted = group.toSorted((a, b) => a.at - b.at)
    const middle = sorted.reduce((sum, stretch) => sum + stretch.at, 0) / sorted.length
    sorted.forEach((stretch, index) => {
      stretch.at = middle + (index - (sorted.length - 1) / 2) * LINK_GAP
    })
  }
}

/** A block joined to itself: a loop out of its right edge. */
export function looped(shape: Shape): Route {
  const right = shape.x + shape.w
  const from = bare(attachToOutline(shape, { x: right, y: shape.y + shape.h * 0.3, side: Position.Right }))
  const to = bare(attachToOutline(shape, { x: right, y: shape.y + shape.h * 0.7, side: Position.Right }))
  const points = [from, { x: right + LOOP, y: from.y }, { x: right + LOOP, y: to.y }, to]
  return { d: trace(points, RADIUS), points, label: null, lines: [], whole: true, badge: null }
}

/** The path of a line through these points, with corners as round as there is room for. */
export function trace(points: readonly Point[], radius: number): string {
  // Where the line is already standing is not a corner.
  const [start, ...rest] = points.filter((point, index) => index === 0 || point.x !== points[index - 1]!.x || point.y !== points[index - 1]!.y)
  if (!start) return ''

  let at = start
  let d = `M${n(start.x)} ${n(start.y)}`
  for (const [index, corner] of rest.entries()) {
    const after = rest[index + 1]
    // The last point is where the line ends.
    if (!after) return `${d}L${n(corner.x)} ${n(corner.y)}`
    // Each corner is rounded by what the pieces on either side of it allow, so that two corners
    // sharing a short piece meet in its middle.
    const round = Math.min(radius, distance(rest[index - 1] ?? start, corner) / 2, distance(corner, after) / 2)
    if (round < 0.5) {
      d += `L${n(corner.x)} ${n(corner.y)}`
      at = corner
      continue
    }
    const into = shortOf(corner, at, round)
    const outOf = shortOf(corner, after, round)
    if (into.x !== at.x || into.y !== at.y) d += `L${n(into.x)} ${n(into.y)}`
    d += `Q${n(corner.x)} ${n(corner.y)} ${n(outOf.x)} ${n(outOf.y)}`
    at = outOf
  }
  return d
}

/** The point this distance from `from` along the way to `to`. */
export function shortOf(from: Point, to: Point, by: number): Point {
  const length = distance(from, to) || 1
  return { x: from.x + ((to.x - from.x) / length) * by, y: from.y + ((to.y - from.y) / length) * by }
}

/** Returns the cubic Bézier control points used by `curve(a, b)`. */
export function curveControls(a: Anchor, b: Anchor): [Point, Point, Point, Point] {
  const across = sideways(a.side)
  const reach = Math.abs(across ? b.x - a.x : b.y - a.y) || Math.abs(across ? b.y - a.y : b.x - a.x)
  const out = outward(a.side)
  const back = outward(b.side)
  return [
    { x: a.x, y: a.y },
    { x: a.x + (out.x * reach) / 2, y: a.y + (out.y * reach) / 2 },
    { x: b.x + (back.x * reach) / 2, y: b.y + (back.y * reach) / 2 },
    { x: b.x, y: b.y },
  ]
}

/** A line that bends gradually from the way it leaves one block into the way it arrives at the other. */
export function curve(a: Anchor, b: Anchor): string {
  const [p0, p1, p2, p3] = curveControls(a, b)
  return `M${n(p0.x)} ${n(p0.y)}C${n(p1.x)} ${n(p1.y)} ${n(p2.x)} ${n(p2.y)} ${n(p3.x)} ${n(p3.y)}`
}

/** The way out of a block through each of its sides. */
export function outward(side: Position): Point {
  switch (side) {
    case Position.Left:
      return { x: -1, y: 0 }
    case Position.Right:
      return { x: 1, y: 0 }
    case Position.Top:
      return { x: 0, y: -1 }
    case Position.Bottom:
      return { x: 0, y: 1 }
  }
}

/** The straight pieces of a connection's line, the longest first. */
export function longestFirst(route: Route): [Point, Point][] {
  return [...pieces(route.points)].toSorted((a, b) => distance(...b) - distance(...a))
}

/**
 * Finds a place on a connection's line for a box as wide as the words on it and `h` tall: in the
 * middle of the longest stretch of it, kept clear of the block it leaves and of the arrow it
 * arrives at. Where a block, another line or words already placed cover that place, the box steps
 * along the line, and then stands beside it. When `steppable`, and no place along the line is
 * clear, it steps just over or under a block it would stand on; where nothing is clear, the
 * middle of the line is as good as anywhere. The rects in `badges` — a block's count standing
 * over its corner — are not stood under even in that last resort, where any place keeps the
 * words clear of them.
 */
export function placeBox(size: Size, route: Route, blocks: readonly Rect[], placed: readonly Rect[], lines: readonly Rect[], steppable: boolean, badges: readonly Rect[] = []): { box: Rect; clear: boolean } {
  const { w, h } = size
  const candidates = longestFirst(route).flatMap(([from, to]) => {
    const middle = onStretch(from, to, 1 / 2, w, h)
    return [middle, onStretch(from, to, 1 / 4, w, h), onStretch(from, to, 3 / 4, w, h), stoodBeside(middle, from, to, -1, h), stoodBeside(middle, from, to, 1, h)]
  })
  const clear = (box: Rect) => !touching(box, blocks, WORDS.fromBlock) && !touching(box, placed, WORDS.fromBlock) && !touching(box, lines, 3)
  const found = candidates.find(clear)
  if (found) return { box: found, clear: true }
  const middle = candidates[0]!
  // A box sits well inside a block — further in on both axes than the half of the padding a word
  // may go under a block where it still fits its stretch — where the words would not read.
  const deepIn = (box: Rect, block: Rect) =>
    Math.min(box.x + box.w, block.x + block.w) - Math.max(box.x, block.x) > WORDS.padding / 2 &&
    Math.min(box.y + box.h, block.y + block.h) - Math.max(box.y, block.y) > WORDS.padding / 2
  // Where nothing is clear, the words still keep off a badge where any place does, and out of the
  // blocks themselves: the count must not stand over them, and no place buries them past reading.
  // Where none of that is left either, they stand just over the badge that was in the way, kept as
  // far from it as words are from a block; a small overlap with a block's edge is as far as they read.
  const avoidsObstacles = (box: Rect) =>
    !touching(box, badges, WORDS.fromBlock) && !touching(box, placed, WORDS.fromBlock) && !touching(box, lines, 3) && !blocks.some((block) => deepIn(box, block))
  const unhidden = touching(middle, badges, WORDS.fromBlock)
    ? candidates.find(avoidsObstacles) ?? badges
        .filter((badge) => touching(middle, [badge], WORDS.fromBlock))
        .map((badge) => ({ ...middle, y: badge.y - WORDS.fromBlock - h }))
        .find(avoidsObstacles)
    : undefined
  if (!steppable) return { box: unhidden ?? middle, clear: false }
  const covered = blocks.filter((block) => deepIn(middle, block))
  const step = BADGE.size / 2 + WORDS.fromBlock
  const stepped = covered.flatMap((block) => [
    { ...middle, y: block.y - step - h },
    { ...middle, y: block.y + block.h + step },
  ])
  const steppedClear = stepped.find(clear)
  return { box: steppedClear ?? unhidden ?? middle, clear: steppedClear !== undefined }
}

/** A box of words with its middle at a given point of a straight piece of a line, kept clear of both ends of the piece: the arrow counts for more than a corner. */
export function onStretch(from: Point, to: Point, part: number, w: number, h: number): Rect {
  const along: 'x' | 'y' = Math.abs(to.x - from.x) >= Math.abs(to.y - from.y) ? 'x' : 'y'
  const half = (along === 'x' ? w : h) / 2
  const start = from[along]
  const end = to[along]
  // The room left at the low end of the piece and at its high end, each towards its own end of the line.
  const [low, high] = start <= end ? [WORDS.fromStart, WORDS.fromArrow] : [WORDS.fromArrow, WORDS.fromStart]
  const room: [number, number] = [Math.min(start, end) + low + half, Math.max(start, end) - high - half]
  const middle = { x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part }
  // A piece too short for the words to clear both ends has them in the middle of it all the same.
  middle[along] = room[0] <= room[1] ? clamp(middle[along], room[0], room[1]) : (start + end) / 2
  return { x: middle.x - w / 2, y: middle.y - h / 2, w, h }
}

/** The same box, stood just off the piece: above or below one that runs sideways, and to one side of one that runs end-on. */
export function stoodBeside(box: Rect, from: Point, to: Point, way: -1 | 1, h: number): Rect {
  const runsSideways = Math.abs(to.x - from.x) >= Math.abs(to.y - from.y)
  return runsSideways ? { ...box, y: box.y + way * (h / 2 + WORDS.beside) } : { ...box, x: box.x + way * (box.w / 2 + WORDS.beside) }
}

/**
 * Moves places on an edge apart, each as near where it was as the others leave it. Places closer
 * than a link's width are spread about their middle; a group that then reaches past the corners of
 * the edge is brought back inside them; and where there are too many for each to have a link's
 * width, they are spread evenly from corner to corner.
 */
export function spreadOut(places: readonly number[], from: number, to: number): number[] {
  const room = to - from
  if (room <= 0) return places.map(() => (from + to) / 2)

  const sorted = places.map((at, index) => ({ at, index })).toSorted((a, b) => a.at - b.at || a.index - b.index)
  // Places too close together are taken together, each group about where its members were.
  const groups: { at: number; index: number }[][] = []
  for (const place of sorted) {
    const group = groups.at(-1)
    if (group && place.at - group.at(-1)!.at < LINK_GAP) group.push(place)
    else groups.push([place])
  }

  const out = [...places]
  for (const group of groups) {
    const middle = group.reduce((sum, place) => sum + place.at, 0) / group.length
    const width = (group.length - 1) * LINK_GAP
    // The whole group moves by as much as it takes to bring it inside the corners, when it can.
    const shift = width > room ? 0 : Math.min(0, to - (middle + width / 2)) + Math.max(0, from - (middle - width / 2))
    group.forEach((place, at) => {
      out[place.index] = width > room ? from + (at * room) / (group.length - 1) : middle + (at - (group.length - 1) / 2) * LINK_GAP + shift
    })
  }
  return out
}


