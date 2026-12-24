import { Position } from '@xyflow/react'
import { attachToOutline } from '../model/blockOutline.ts'
import type { BlockShape } from '../model/blockShapes.ts'
import { shapeBoxOf } from '../model/blockText.ts'
import { wordsOf } from '../model/connections.ts'
import { isGroup, rectOf } from '../model/groups.ts'
import type { Rect } from '../model/groups.ts'
import { lineOf } from '../model/lines.ts'
import type { Point } from '../model/ops.ts'
import { textWidth, wrapWholeWords } from '../model/text.ts'
import type { LineStyle, Model } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import { opposite } from './routeGeometry.ts'

/*
 * How connections are drawn. Every connection is worked out here together with all the others,
 * from where the blocks sit: where it leaves its block and where it arrives, the corners of its
 * line, and the box its words take up. Nothing of this is stored, and no rule reads any of it.
 */

/** A rectangle on the canvas, such as a block's position and size. */
export type Box = { x: number; y: number; w: number; h: number }

/** A block or a group as the connections see it: where it sits on the canvas. */
export type Shape = Box & { id: string; group?: boolean; shape?: BlockShape }

/** A connection as it is drawn. It carries a badge when there are open questions about it. */
export type Link = { id: string; from: string; to: string; line: LineStyle; label: string; badge?: boolean }

/** A connection's line, ready to draw: its path, the points it runs through, the box its words take up, the lines they are set on and whether those say all of them, and the box of its badge. */
export type Route = { d: string; points: Point[]; label: Rect | null; lines: string[]; whole: boolean; badge: Rect | null }

/** A point on the edge of a block, and the side of the block it is on. */
type Anchor = Point & { side: Position }

/** The least room kept between two connections: where they leave a block, and where they run side by side. */
export const LINK_GAP = 24

/** How close to the corner of a block a connection may attach. */
const CORNER = 12

/** How far a connection runs straight out of a block before it turns. */
const STUB = 28

/** How round the corner of a connection is. */
const RADIUS = 14

/** How far a block joined to itself loops out of its edge. */
const LOOP = 36

/**
 * The words on a connection: how they are sized, and how they keep clear of what is around them. Their size is repeated in
 * tokens.css, and a test holds the two together. Where the line has not the room for them on one line they are set on as
 * many as `mostLines`, and keep `fromBlock` from a block where there is the room for that.
 */
export const WORDS = { size: 11.5, height: 18, padding: 8, fromStart: 6, fromArrow: 20, beside: 4, fromBlock: 4, mostLines: 3 }

/** The badge that says how many open questions there are about a connection: how wide it is, and how far from the words on the same connection. */
export const BADGE = { size: 18, gap: 4 }

/** How far the line is cut away beyond the words it is cut away under. */
export const WORDS_MARGIN = 3

/** The name of the mask that cuts the lines of connections under the words on them, so that the words read wherever they land. */
export const LINK_WORDS = 'link-words'

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value))

/** The point where an attachment is, without the side of the block it is on. */
const bare = (at: Point): Point => ({ x: at.x, y: at.y })

/** A number for a path: rounded, and without a trailing ".0". */
const n = (value: number): string => String(Math.round(value * 100) / 100)

const distance = (from: Point, to: Point): number => Math.hypot(to.x - from.x, to.y - from.y)

const sideways = (side: Position): boolean => side === Position.Left || side === Position.Right

/**
 * Every connection's line, worked out together. Each attaches to the side of its block that faces
 * the other block, at a point of its own; turns with a straight stretch in the middle that gets a
 * lane to itself where other connections would share it; and has its words put on its line, with
 * the badge of its questions beside them. A connection whose block is missing, or has no size
 * yet, is left out.
 */
export function routeLinks(shapes: readonly Shape[], links: readonly Link[]): Map<string, Route> {
  const byId = new Map(shapes.map((shape) => [shape.id, shape] as const))
  const routes = new Map<string, Route>()
  // A connection that runs into itself is drawn where it is, without a lane.
  for (const link of links) {
    const from = byId.get(link.from)
    if (from && from.w > 0 && from.h > 0 && link.from === link.to) routes.set(link.id, looped(from))
  }
  const live = attach(shapes, links)

  // The connections that turn are drawn once they have all been measured, so that those which
  // would run along the same stretch can be given a lane each.
  const bending: { link: Link; turn: Turn }[] = []
  for (const { link, a, b, from, to } of live) {
    const turn = link.line === 'straight' || link.line === 'curved' ? undefined : turnOut(attachToOutline(from, a), attachToOutline(to, b))
    if (turn) bending.push({ link, turn })
    else {
      const ends = [attachToOutline(from, a, link.line === 'curved' ? undefined : b), attachToOutline(to, b, link.line === 'curved' ? undefined : a)] as const
      const points = ends.map(bare)
      routes.set(link.id, { d: link.line === 'curved' ? curve(...ends) : trace(points, 0), points, label: null, lines: [], whole: true, badge: null })
    }
  }
  intoLanes(bending.map(({ turn }) => turn.stretch))
  for (const { link, turn } of bending) {
    const points = turn.corners(clamp(turn.stretch.at, turn.stretch.room[0], turn.stretch.room[1])).map(bare)
    routes.set(link.id, { d: trace(points, link.line === 'angled' ? 0 : RADIUS), points, label: null, lines: [], whole: true, badge: null })
  }

  // The words go on last, each keeping clear of the blocks, of the lines and of the words already placed. The badge of a
  // connection's questions goes with its words, as one box, so the two keep clear of everything together.
  const blocks = shapes.filter((shape) => !shape.group).map(({ x, y, w, h }) => ({ x, y, w, h }))
  const lines = [...routes].flatMap(([id, route]) => pieces(route.points).map(([from, to]) => ({ id, rect: thin(from, to) })))
  const placed: Rect[] = []
  for (const { link, from, to } of live) {
    const route = routes.get(link.id)!
    const words = link.label === '' ? 0 : textWidth(link.label, WORDS.size) + WORDS.padding
    // The badge keeps a little from the words; with none, it is the whole box.
    const withBadge = link.badge ? BADGE.size + (words > 0 ? BADGE.gap : 0) : 0
    if (words + withBadge === 0) continue
    const others = lines.filter((line) => line.id !== link.id).map((line) => line.rect)
    // On one line, where there is a clear place for them, or where the longest stretch of the line, running between the
    // blocks at its two ends, holds them: a word may then go half the padding under a block, which is as far as it reads.
    // Where the stretch does not hold them, they are set on lines no wider than it has room for, so that they do not go
    // under a block.
    const stretch = sidewaysStretch(route)
    // The words that do not fit the longest stretch are folded onto lines no wider than it (below);
    // only where they already fit can their box step over a block it would stand on, since folding
    // keeps the words on their line where the room is tight.
    let at = placeBox({ w: words + withBadge, h: WORDS.height }, route, blocks, placed, others, !(stretch > 0 && words + withBadge > stretch + WORDS.padding))
    let set: string[] = [link.label]
    let whole = true
    if (stretch > 0 && !at.clear && words + withBadge > stretch + WORDS.padding) {
      const fold = (room: number) => wrapWholeWords(link.label, WORDS.size, room, WORDS.mostLines)
      // As wide as leaves them as far from the blocks as words are kept where there is the room; and, where a word is then
      // too wide for its line, as near as the blocks themselves.
      const far = fold(stretch - 2 * (WORDS.fromBlock + WORDS.padding / 2) - withBadge)
      const near = far.whole ? far : fold(stretch - withBadge)
      // The box that lines take up with the badge after them.
      const sized = (lines: readonly string[]): Size => ({ w: Math.max(...lines.map((line) => textWidth(line, WORDS.size))) + WORDS.padding + withBadge, h: lines.length * WORDS.height })
      if (near.whole) {
        at = placeBox(sized(near.lines), route, blocks, placed, others, false)
        set = near.lines
      } else {
        // No whole word for the gap. Before any is left out, the words stand over the two blocks the line joins, above them
        // or under, as they are or on the lines that leave the least out.
        const ends: [Shape, Shape] = [from, to]
        const asTheyAre = overTheBlocks(sized([link.label]), route, ends, blocks, placed, others)
        const onLines = asTheyAre ? null : overTheBlocks(sized(near.lines), route, ends, blocks, placed, others)
        if (asTheyAre || onLines) {
          at = { box: asTheyAre ?? onLines!, clear: true }
          if (!asTheyAre) {
            set = near.lines
            whole = near.whole
          }
        } else {
          at = placeBox(sized(near.lines), route, blocks, placed, others, false)
          set = near.lines
          whole = near.whole
        }
      }
    }
    route.label = words === 0 ? null : { ...at.box, w: at.box.w - withBadge }
    route.lines = set
    route.whole = whole
    // The badge stands level with the middle of the words, be they on one line or more.
    route.badge = link.badge ? { x: at.box.x + at.box.w - BADGE.size, y: at.box.y + (at.box.h - BADGE.size) / 2, w: BADGE.size, h: BADGE.size } : null
    placed.push(at.box)
  }
  return routes
}

/** The size of a box, before it is given a place. */
type Size = { w: number; h: number }

/**
 * A place for a box with the words on a connection over the two blocks its line joins, where the line is one straight
 * stretch too narrow for them: above both blocks or under them, over the middle of the line, clear of the badge of a
 * block's questions, which stands over its corner. Nothing where the line is not one stretch, or where something already
 * stands in both places.
 */
function overTheBlocks(size: Size, route: Route, ends: readonly [Shape, Shape], blocks: readonly Rect[], placed: readonly Rect[], lines: readonly Rect[]): Rect | null {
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
function sidewaysStretch(route: Route): number {
  const longest = longestFirst(route)[0]
  if (!longest) return 0
  const [from, to] = longest
  return Math.abs(to.x - from.x) >= Math.abs(to.y - from.y) ? distance(from, to) : 0
}

/**
 * Every connection's line in a diagram, with its blocks and groups as the connections see them.
 * The connections in `asked` carry the badge of their open questions.
 */
export function routesOf(model: Model, asked: ReadonlySet<string> = new Set(), packs?: readonly PackManifest[]): Map<string, Route> {
  return routeLinks(
    model.nodes.map((node) => ({ id: node.id, ...shapeBoxOf(model, node, packs), group: isGroup(node) })),
    model.edges.map((edge) => ({ id: edge.id, from: edge.from, to: edge.to, line: lineOf(edge), label: wordsOf(edge), badge: asked.has(edge.id) })),
  )
}

/**
 * The x reach of each connection's question badge that may stand where a block's bottom-edge mark
 * hangs, as distances from that block's right edge, from the badge's left edge to its right. The
 * mark that hangs on the bottom edge steps aside for these, so it does not stand on the badge
 * that a connection's questions carry (PR #444 review). A badge is one of these when it lies
 * over the block, and within the band the mark is drawn in at any scale: its top stays
 * MARK_DRAWN_TOP above the bottom edge whatever the scale, and below that the mark hangs at most
 * a drawn mark's width by the greatest scale the block allows.
 */
export type BadgeReach = { left: number; right: number }

/** How far above the bottom edge the drawn mark's top edge stays, whatever its scale (tools.css). */
const MARK_DRAWN_TOP = 11
/** How wide the mark is drawn at 100%, in canvas units (markSize.ts). */
const MARK_DRAWN_SPAN = 20

export function badgeReachesOf(model: Model, routes: ReadonlyMap<string, Route>): Map<string, BadgeReach[]> {
  const blocks = model.nodes
    .filter((node) => !isGroup(node))
    .map((node) => ({ id: node.id, ...rectOf(model, node.id) }))
  const out = new Map<string, BadgeReach[]>()
  for (const route of routes.values()) {
    const badge = route.badge
    if (!badge) continue
    for (const block of blocks) {
      const mostScale = Math.min(block.w, block.h) * 2 / 5 / MARK_DRAWN_SPAN
      // The band the mark is drawn in, from its pinned top to its hang at the greatest scale.
      const bandTop = block.y + block.h - MARK_DRAWN_TOP
      const bandBottom = bandTop + MARK_DRAWN_SPAN * mostScale
      if (
        badge.y < bandBottom &&
        badge.y + BADGE.size > bandTop &&
        badge.x < block.x + block.w &&
        badge.x + BADGE.size > block.x
      ) {
        const list = out.get(block.id) ?? []
        list.push({ left: block.x + block.w - badge.x - BADGE.size, right: block.x + block.w - badge.x })
        out.set(block.id, list)
      }
    }
  }
  return out
}

/**
 * The line that follows the pointer while a connection is being drawn. It leaves its block the
 * way a finished connection does, so that what is drawn is what will be got.
 */
export function linkInProgress(shape: Box & Pick<Shape, 'shape'>, towards: Point): string {
  const a = port(shape, { x: towards.x, y: towards.y, w: 0, h: 0 })
  const b: Anchor = { ...towards, side: opposite(a.side) }
  const turn = turnOut(attachToOutline(shape, a), b)
  if (!turn) return trace([attachToOutline(shape, a, b), b], 0)
  return trace(turn.corners(clamp(turn.stretch.at, turn.stretch.room[0], turn.stretch.room[1])), RADIUS)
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

/**
 * Where a connection leaves one block on its way to another: the side of the block that faces the
 * other along the longer of the two ways there, and the point on it where the two blocks meet.
 */
function port(shape: Box, other: Box): Anchor {
  const across = Math.abs(other.x + other.w / 2 - (shape.x + shape.w / 2)) >= Math.abs(other.y + other.h / 2 - (shape.y + shape.h / 2))
  if (across) {
    const side = other.x + other.w / 2 < shape.x + shape.w / 2 ? Position.Left : Position.Right
    return { x: side === Position.Left ? shape.x : shape.x + shape.w, y: meeting(shape.y, shape.h, other.y, other.h), side }
  }
  const side = other.y + other.h / 2 < shape.y + shape.h / 2 ? Position.Top : Position.Bottom
  return { x: meeting(shape.x, shape.w, other.x, other.w), y: side === Position.Top ? shape.y : shape.y + shape.h, side }
}

/**
 * Where along their facing edges two blocks meet. When the edges lie across each other, it is one
 * point for both, a little in from where they overlap, so that the line between them is straight.
 * Otherwise it is the point of this edge nearest the middle of the other.
 */
function meeting(from: number, length: number, otherFrom: number, otherLength: number): number {
  const low = Math.max(from, otherFrom) + CORNER
  const high = Math.min(from + length, otherFrom + otherLength) - CORNER
  if (low <= high) return clamp((from + otherFrom + (length + otherLength) / 2) / 2, low, high)
  return clamp(otherFrom + otherLength / 2, from + CORNER, from + length - CORNER)
}

type Attached = { link: Link; from: Shape; to: Shape; a: Anchor; b: Anchor }

/**
 * The ends of the connections that are drawn, each at the anchor it attaches at, with the room
 * their edges need given: connections that would run along one stretch draw from their own
 * places, so the anchors are where the lines are drawn from and the only places a badge can
 * hang. A connection whose block is missing, has no size, or runs into itself is left out; the
 * caller draws such a one as it can.
 */
function attach(shapes: readonly Shape[], links: readonly Link[]): Attached[] {
  const byId = new Map(shapes.map((shape) => [shape.id, shape] as const))
  const live: Attached[] = []
  for (const link of links) {
    const from = byId.get(link.from)
    const to = byId.get(link.to)
    // A block that is not there, or that has no size yet, has nothing for a connection to attach to.
    if (!from || !to || from.w <= 0 || from.h <= 0 || to.w <= 0 || to.h <= 0 || from === to) continue
    live.push({ link, from, to, a: port(from, to), b: port(to, from) })
  }
  giveRoom(live)
  return live
}

/**
 * Gives the connections that leave or arrive at the same edge of a block a point each, by moving
 * the points apart where they are closer than a link's width.
 */
function giveRoom(live: readonly Attached[]): void {
  const edges = new Map<string, { shape: Shape; anchors: Anchor[] }>()
  for (const { from, to, a, b } of live) {
    for (const [shape, anchor] of [
      [from, a],
      [to, b],
    ] as const) {
      const key = `${shape.id}:${anchor.side}`
      const edge = edges.get(key) ?? { shape, anchors: [] }
      edge.anchors.push(anchor)
      edges.set(key, edge)
    }
  }

  for (const { shape, anchors } of edges.values()) {
    if (anchors.length < 2) continue
    const across = sideways(anchors[0]!.side)
    const start = (across ? shape.y : shape.x) + CORNER
    const places = spreadOut(anchors.map((anchor) => (across ? anchor.y : anchor.x)), start, start + (across ? shape.h : shape.w) - 2 * CORNER)
    anchors.forEach((anchor, index) => {
      if (across) anchor.y = places[index]!
      else anchor.x = places[index]!
    })
  }
}

/** The straight stretch in the middle of a connection that turns, which can be moved sideways into a lane of its own. */
type Stretch = { axis: 'x' | 'y'; at: number; from: number; to: number; room: [number, number] }

/** A connection that turns: the corners of its line for a given lane, and the stretch that runs in it. */
type Turn = { stretch: Stretch; corners: (lane: number) => Point[] }

/**
 * How a connection turns between the two points it attaches at. It runs straight out of each
 * block a little way, then across to the row of the other, and so into it. Nothing is returned
 * when the two points are within a link's width of each other, or when there is no room between
 * the blocks to turn in: the connection is then one straight line.
 */
function turnOut(a: Anchor, b: Anchor): Turn | undefined {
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

/** A point on a line that runs the `along` way: `first` of the way along it, and `second` of the way across. */
function spot(along: 'x' | 'y', first: number, second: number): Point {
  return along === 'x' ? { x: first, y: second } : { x: second, y: first }
}

/**
 * Moves the middle stretches of connections that would run along the same line into lanes of their
 * own. Two stretches are in each other's way when they run the same way, this close side by side,
 * and over some of the same ground; those are spread evenly about where their middles were.
 */
function intoLanes(stretches: Stretch[]): void {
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
function looped(shape: Shape): Route {
  const right = shape.x + shape.w
  const from = bare(attachToOutline(shape, { x: right, y: shape.y + shape.h * 0.3, side: Position.Right }))
  const to = bare(attachToOutline(shape, { x: right, y: shape.y + shape.h * 0.7, side: Position.Right }))
  const points = [from, { x: right + LOOP, y: from.y }, { x: right + LOOP, y: to.y }, to]
  return { d: trace(points, RADIUS), points, label: null, lines: [], whole: true, badge: null }
}

/** The path of a line through these points, with corners as round as there is room for. */
function trace(points: readonly Point[], radius: number): string {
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
function shortOf(from: Point, to: Point, by: number): Point {
  const length = distance(from, to) || 1
  return { x: from.x + ((to.x - from.x) / length) * by, y: from.y + ((to.y - from.y) / length) * by }
}

/** A line that bends gradually from the way it leaves one block into the way it arrives at the other. */
function curve(a: Anchor, b: Anchor): string {
  const across = sideways(a.side)
  const reach = Math.abs(across ? b.x - a.x : b.y - a.y) || Math.abs(across ? b.y - a.y : b.x - a.x)
  const out = outward(a.side)
  const back = outward(b.side)
  return `M${n(a.x)} ${n(a.y)}C${n(a.x + (out.x * reach) / 2)} ${n(a.y + (out.y * reach) / 2)} ${n(b.x + (back.x * reach) / 2)} ${n(b.y + (back.y * reach) / 2)} ${n(b.x)} ${n(b.y)}`
}

/** The way out of a block through each of its sides. */
function outward(side: Position): Point {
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

/** The straight pieces of a line, from its start to its end. */
function pieces(points: readonly Point[]): [from: Point, to: Point][] {
  return points.slice(1).map((to, index) => [points[index]!, to])
}

/** A straight piece of a line as a rectangle with no width or no height, so that words can keep clear of it. */
function thin(from: Point, to: Point): Rect {
  return { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), w: Math.abs(to.x - from.x), h: Math.abs(to.y - from.y) }
}

/** True when a box comes within `by` of any of the rectangles. */
function touching(box: Rect, others: readonly Rect[], by: number): boolean {
  return others.some((other) => box.x < other.x + other.w + by && other.x < box.x + box.w + by && box.y < other.y + other.h + by && other.y < box.y + box.h + by)
}

/** The straight pieces of a connection's line, the longest first. */
function longestFirst(route: Route): [Point, Point][] {
  return [...pieces(route.points)].toSorted((a, b) => distance(...b) - distance(...a))
}

/**
 * Finds a place on a connection's line for a box as wide as the words on it and `h` tall: in the
 * middle of the longest stretch of it, kept clear of the block it leaves and of the arrow it
 * arrives at. Where a block, another line or words already placed cover that place, the box steps
 * along the line, and then stands beside it. When `steppable`, and no place along the line is
 * clear, it steps just over or under a block it would stand on; where nothing is clear, the
 * middle of the line is as good as anywhere.
 */
function placeBox(size: Size, route: Route, blocks: readonly Rect[], placed: readonly Rect[], lines: readonly Rect[], steppable: boolean): { box: Rect; clear: boolean } {
  const { w, h } = size
  const candidates = longestFirst(route).flatMap(([from, to]) => {
    const middle = onStretch(from, to, 1 / 2, w, h)
    return [middle, onStretch(from, to, 1 / 4, w, h), onStretch(from, to, 3 / 4, w, h), stoodBeside(middle, from, to, -1, h), stoodBeside(middle, from, to, 1, h)]
  })
  const clear = (box: Rect) => !touching(box, blocks, WORDS.fromBlock) && !touching(box, placed, WORDS.fromBlock) && !touching(box, lines, 3)
  const found = candidates.find(clear)
  if (found) return { box: found, clear: true }
  const middle = candidates[0]!
  if (!steppable) return { box: middle, clear: false }
  // Only a box that sits well inside a block — further in on both axes than the half of the
  // padding a word may go under a block where it still fits its stretch — steps aside.
  const deep = (block: Rect) =>
    Math.min(middle.x + middle.w, block.x + block.w) - Math.max(middle.x, block.x) > WORDS.padding / 2 &&
    Math.min(middle.y + middle.h, block.y + block.h) - Math.max(middle.y, block.y) > WORDS.padding / 2
  const covered = blocks.filter(deep)
  const step = BADGE.size / 2 + WORDS.fromBlock
  const stepped = covered.flatMap((block) => [
    { ...middle, y: block.y - step - h },
    { ...middle, y: block.y + block.h + step },
  ])
  const steppedClear = stepped.find(clear)
  return { box: steppedClear ?? middle, clear: steppedClear !== undefined }
}

/** A box of words with its middle at a given point of a straight piece of a line, kept clear of both ends of the piece: the arrow counts for more than a corner. */
function onStretch(from: Point, to: Point, part: number, w: number, h: number): Rect {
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
function stoodBeside(box: Rect, from: Point, to: Point, way: -1 | 1, h: number): Rect {
  const runsSideways = Math.abs(to.x - from.x) >= Math.abs(to.y - from.y)
  return runsSideways ? { ...box, y: box.y + way * (h / 2 + WORDS.beside) } : { ...box, x: box.x + way * (box.w / 2 + WORDS.beside) }
}
