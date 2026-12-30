import { Position } from '@xyflow/react'
import { boundsOf } from '../model/groups.ts'
import type { Rect } from '../model/groups.ts'
import type { Point } from '../model/ops.ts'
import type { LineStyle } from '../model/types.ts'
import { anchorOn, CORNER, LINK_GAP, pieces, sideways, spot, STUB, thin, touching } from './routeGeometry.ts'
import type { Anchor, Shape } from './routeGeometry.ts'

/*
 * Other ways to draw the connections whose usual line runs through a block they do not join. A small fixed set of ways is
 * tried for each and the shortest clear one is taken. Every other line is only looked at, never changed.
 */

/** A connection and the two places its usual line attaches at. */
export type AttachedLine = {
  link: { id: string; line: LineStyle; manual?: { waypoints?: readonly Point[]; from?: unknown; to?: unknown } }
  from: Shape
  to: Shape
  a: Anchor
  b: Anchor
  pinFrom?: boolean
  pinTo?: boolean
}

/** Another way to draw a connection: where it leaves and arrives, and the corners between. */
export type Way = { a: Anchor; b: Anchor; corners: Point[] }

/** How far a line that goes round a block stays from it, and the least it keeps from any block. */
const ROUND = 14
const LEAST = 10

/** The least straight run into a block, which is the room its arrow needs. */
const ARROW = 20

/** How far each place for a stretch is moved aside, in turn, where another line is already there. */
const SHIFTS = [0, LINK_GAP, -LINK_GAP]

/** How far outside the blocks concerned any of the ways can reach. */
const REACH = STUB + 2 * LINK_GAP + ROUND

const axisOf = (side: Position): 'x' | 'y' => (sideways(side) ? 'x' : 'y')
const outwardOf = (side: Position): number => (side === Position.Left || side === Position.Top ? -1 : 1)
const aheadOf = (anchor: Anchor, corner: Point): number => (corner[axisOf(anchor.side)] - anchor[axisOf(anchor.side)]) * outwardOf(anchor.side)
const runsOf = (points: readonly Point[]): Rect[] => pieces(points).map(([from, to]) => thin(from, to))
const isFlat = (run: Rect): boolean => run.w >= run.h

/**
 * Returns another way for each connection whose line, as given in `drawn`, runs through a block it does not join. A
 * connection with no clear way is left out, as is one drawn straight or curved by choice. Notes and groups are not in the way.
 */
export function routeAround(shapes: readonly Shape[], attached: readonly AttachedLine[], drawn: ReadonlyMap<string, { points: readonly Point[] }>): Map<string, Way> {
  const near = blockFinder(shapes.filter((shape) => !shape.group && !shape.note))
  // A line that finds no way round goes back to its usual place, which another may have taken by then. So the ways are worked
  // out again with that place kept free. Each time at least one more line stays, so this ends.
  const staying = new Set<string>()
  for (;;) {
    const { ways, stuck } = waysAround(near, attached, drawn, staying)
    if (stuck.length === 0) return ways
    for (const id of stuck) staying.add(id)
  }
}

/** Returns another way for each connection that crosses a block and is not among those `staying`, and the ids of those that have none. */
function waysAround(near: BlockFinder, attached: readonly AttachedLine[], drawn: ReadonlyMap<string, { points: readonly Point[] }>, staying: ReadonlySet<string>): { ways: Map<string, Way>; stuck: string[] } {
  const lines = attached.map((line) => ({ ...line }))
  const runs = new Map([...drawn].map(([id, { points }]) => [id, runsOf(points)] as const))
  const crossing = lines.flatMap((line) => {
    const { link, from, to } = line
    // Manual waypoints stay pinned where the user dragged them; their segments stay in `runs` as obstacles for others.
    if (link.line === 'straight' || link.line === 'curved' || staying.has(link.id) || (link.manual?.waypoints && link.manual.waypoints.length > 0)) return []
    const crossed = pieces(drawn.get(link.id)!.points).flatMap(([start, end]) => near(thin(start, end), 0).filter((block) => block !== from && block !== to && crosses(start, end, block)))
    if (crossed.length === 0) return []
    // The usual line of one that is about to move is not in the way of the others.
    const usual = runs.get(link.id)!
    runs.delete(link.id)
    return { line, crossed, usual }
  })

  const ways = new Map<string, Way>()
  const stuck: string[] = []
  for (const { line, crossed, usual } of crossing) {
    const { link, from, to } = line
    const whole = boundsOf([from, to, ...crossed])!
    const blocks = near(whole, REACH).filter((block) => block !== from && block !== to)
    const flat: Rect[] = []
    const upright: Rect[] = []
    for (const own of runs.values()) for (const run of own) if (touching(whole, [run], REACH)) (isFlat(run) ? flat : upright).push(run)
    const clear = ({ a, b, corners }: Way) =>
      runsOf([a, ...corners, b]).every(
        (run, at) =>
          !touching(run, blocks, LEAST) &&
          // The first piece touches the block it leaves, and the last the one it arrives at.
          !(at > 0 && touching(run, [from], LEAST)) &&
          !(at < corners.length && touching(run, [to], LEAST)) &&
          !touching(run, isFlat(run) ? flat : upright, LINK_GAP / 2),
      )

    const anchorsOn = (shape: Shape, other: Shape, now: Anchor, pinned: boolean) => {
      // Never move a manually pinned anchor to another side when avoiding obstacles.
      if (pinned) return [now]
      const taken = lines.flatMap((one) => (one === line ? [] : one.from === shape ? one.a : one.to === shape ? one.b : []))
      const sides = [Position.Top, Position.Right, Position.Bottom, Position.Left]
      return sides.flatMap((side) => (side === now.side ? now : (freeAnchor(shape, anchorOn(shape, side, other), taken.filter((anchor) => anchor.side === side)) ?? [])))
    }
    const found = shortestWay(anchorsOn(from, to, line.a, Boolean(line.pinFrom)), anchorsOn(to, from, line.b, Boolean(line.pinTo)), boundsOf(crossed)!, clear)
    if (found) {
      line.a = found.a
      line.b = found.b
      ways.set(link.id, found)
    } else stuck.push(link.id)
    runs.set(link.id, found ? runsOf([found.a, ...found.corners, found.b]) : usual)
  }
  return { ways, stuck }
}

/** The shortest clear way between these places on two blocks: by one corner, by one stretch between two corners, or by a detour to either side of what is crossed. */
function shortestWay(starts: readonly Anchor[], ends: readonly Anchor[], crossed: Rect, clear: (way: Way) => boolean): Way | undefined {
  let shortest: Way | undefined
  let least = Infinity
  const propose = (a: Anchor, b: Anchor, corners: Point[]) => {
    if (aheadOf(a, corners[0]!) < ARROW || aheadOf(b, corners.at(-1)!) < ARROW) return
    // Of two ways as long as each other, the one with fewer corners is taken.
    let length = corners.length
    let last: Point = a
    for (const corner of corners) {
      length += Math.abs(corner.x - last.x) + Math.abs(corner.y - last.y)
      last = corner
    }
    length += Math.abs(b.x - last.x) + Math.abs(b.y - last.y)
    if (length >= least || !clear({ a, b, corners })) return
    shortest = { a, b, corners }
    least = length
  }
  for (const a of starts) {
    for (const b of ends) {
      const along = axisOf(a.side)
      const over = along === 'x' ? 'y' : 'x'
      if (axisOf(b.side) !== along) {
        propose(a, b, [spot(along, b[along], a[over])])
        continue
      }
      const out = a[along] + STUB * outwardOf(a.side)
      const back = b[along] + STUB * outwardOf(b.side)
      const past = [crossed[over] - ROUND, crossed[over] + (along === 'x' ? crossed.h : crossed.w) + ROUND]
      for (const shift of SHIFTS) {
        for (const lane of [out, (out + back) / 2, back]) propose(a, b, [spot(along, lane + shift, a[over]), spot(along, lane + shift, b[over])])
        for (const lane of past) propose(a, b, [spot(along, out, a[over]), spot(along, out, lane + shift), spot(along, back, lane + shift), spot(along, back, b[over])])
      }
    }
  }
  return shortest
}

/** The place nearest `wanted` on the same side of a block that keeps clear of the places taken: a link's width where there is the room, or else half of it. Nothing when the side is full. */
function freeAnchor(shape: Shape, wanted: Anchor, taken: readonly Anchor[]): Anchor | undefined {
  const over = sideways(wanted.side) ? 'y' : 'x'
  const from = shape[over] + CORNER
  const to = shape[over] + (over === 'y' ? shape.h : shape.w) - CORNER
  for (const gap of [LINK_GAP, LINK_GAP / 2]) {
    const [nearest] = [wanted[over], ...taken.flatMap((anchor) => [anchor[over] - gap, anchor[over] + gap])]
      .filter((place) => place >= from && place <= to && taken.every((anchor) => Math.abs(anchor[over] - place) >= gap))
      .toSorted((one, other) => Math.abs(one - wanted[over]) - Math.abs(other - wanted[over]))
    if (nearest !== undefined) return { ...wanted, [over]: nearest }
  }
  return undefined
}

type BlockFinder = (box: Rect, by: number) => Shape[]

/** Finds the blocks within a distance of a box. They are kept in order of their left edges, so that each look is only at those level with the box. */
function blockFinder(shapes: readonly Shape[]): BlockFinder {
  const blocks = shapes.toSorted((one, other) => one.x - other.x)
  const widest = blocks.reduce((most, block) => Math.max(most, block.w), 0)
  return (box, by) => {
    let first = 0
    let end = blocks.length
    while (first < end) {
      const middle = (first + end) >> 1
      if (blocks[middle]!.x + widest + by > box.x) end = middle
      else first = middle + 1
    }
    const found: Shape[] = []
    for (let at = first; at < blocks.length && blocks[at]!.x < box.x + box.w + by; at++) if (touching(box, [blocks[at]!], by)) found.push(blocks[at]!)
    return found
  }
}

/** True when a straight piece of a line runs through a block whose box its own box shares ground with: the corners of the block are not all on one side of it. */
function crosses(from: Point, to: Point, block: Rect): boolean {
  const sideOf = (x: number, y: number) => Math.sign((to.x - from.x) * (y - from.y) - (to.y - from.y) * (x - from.x))
  const right = block.x + block.w
  const bottom = block.y + block.h
  return new Set([sideOf(block.x, block.y), sideOf(right, block.y), sideOf(block.x, bottom), sideOf(right, bottom)]).size > 1
}
