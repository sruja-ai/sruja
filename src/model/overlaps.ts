import type { PackManifest } from '../packs/types.ts'
import { startSizeOf } from './blockText.ts'
import { moveBlocks } from './ops.ts'
import type { Point } from './ops.ts'
import { absoluteOf, parentsFirst, storedOf } from './groups.ts'
import { isNote } from './notes.ts'
import type { Rect } from './groups.ts'
import type { Model } from './types.ts'

/*
 * Where things sit without covering each other. Blocks and groups that sit on top of each other are
 * found here, since part of one of them is then hidden; and so is a clear spot for something new.
 * This is about how the diagram looks, not what it says: no rule reads it, and nothing is stored.
 */

/** Two things that share part of the canvas. `a` comes before `b` in the file. */
export type Overlap = { a: string; b: string }

/** Space left between things that are moved apart. */
export const SEPARATION_GAP = 40

/** A share of the canvas smaller than this is rounding, not an overlap. */
const SLIVER = 0.5

/** Where a block or group sits on the canvas, the groups it is inside, and whether it stays put. */
type Placed = { id: string; rect: Rect; within: ReadonlySet<string>; locked: boolean }

const TOP_LEVEL: ReadonlySet<string> = new Set()

/**
 * Every block and group in the order of the file, with where it sits on the canvas. Groups are
 * placed before what is inside them, so each thing finds its group already placed. A group that
 * is missing, or part of a loop, is left out of the sum, so the block is taken to be at the top level.
 */
function onCanvas(model: Model): Placed[] {
  const done = new Map<string, Placed>()
  for (const node of parentsFirst(model.nodes)) {
    const { x, y, w, h } = storedOf(model, node.id)
    const group = node.parent === undefined ? undefined : done.get(node.parent)
    done.set(node.id, {
      id: node.id,
      rect: { x: x + (group?.rect.x ?? 0), y: y + (group?.rect.y ?? 0), w, h },
      within: group ? new Set([...group.within, group.id]) : TOP_LEVEL,
      locked: node.locked === true,
    })
  }
  return model.nodes.map((node) => done.get(node.id)!)
}

/** True when the two rectangles cover some of the same canvas. */
function shareCanvas(a: Rect, b: Rect): boolean {
  const across = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
  const down = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
  return across > SLIVER && down > SLIVER
}

/** One is inside the other, so their sharing the canvas is what was meant. */
function nested(a: Placed, b: Placed): boolean {
  return a.within.has(b.id) || b.within.has(a.id)
}

/**
 * Every pair of blocks and groups that sit on top of each other. A block inside a group, and a
 * group inside another one, share the canvas on purpose and are left out. A thing that covers a
 * group it is not inside is named with that group, and so are two groups that overlap. A note is
 * left out: one laid over a block is usually a note about that block.
 */
export function overlapsOf(model: Model): Overlap[] {
  const placed = onCanvas(model)
  const notes = new Set(model.nodes.filter(isNote).map((node) => node.id))
  const found: Overlap[] = []
  for (const [index, a] of placed.entries()) {
    for (const b of placed.slice(index + 1)) {
      if (!nested(a, b) && !notes.has(a.id) && !notes.has(b.id) && shareCanvas(a.rect, b.rect)) found.push({ a: a.id, b: b.id })
    }
  }
  return found
}

/** Everything named in at least one pair. */
export function overlappingIds(overlaps: readonly Overlap[]): Set<string> {
  return new Set(overlaps.flatMap((overlap) => [overlap.a, overlap.b]))
}

/** Space left between a block and the one placed beside it, so that the connections between them have room. */
export const BESIDE_GAP = 100

/** Space left between a block and the one placed below or above it. */
export const ROW_GAP = 48

/** The air kept round a place a new thing may take: the dots of a link and the badge of a block's questions live between the blocks, and a block that touches another has none of it. */
export const CLEARANCE = 24

/** The rectangle with `by` more air on every side of it. */
function grown(rect: Rect, by: number): Rect {
  return { x: rect.x - by, y: rect.y - by, w: rect.w + 2 * by, h: rect.h + 2 * by }
}

/**
 * A point where a thing of this size covers nothing, starting from `at`. When something is in the
 * way there, the nearest clear place is found below it and above it, each the usual room away
 * from whatever was in the way, and the nearer of the two is given; below, when they are as near.
 * The groups that `beside` is inside are not in the way, since the new thing is meant to go there with it.
 */
export function clearAt(model: Model, at: Point, size: { w: number; h: number }, beside?: string): Point {
  const placed = onCanvas(model)
  const home = placed.find((thing) => thing.id === beside)
  const inTheWay = (y: number) => placed.filter((thing) => thing.id !== beside && !home?.within.has(thing.id) && shareCanvas(grown({ x: at.x, y, ...size }, CLEARANCE), thing.rect))

  // Each step goes clear of everything that was in the way, so the next step is always further on and this ends.
  let below = at.y
  for (let hits = inTheWay(below); hits.length > 0; hits = inTheWay(below)) below = Math.max(...hits.map((thing) => thing.rect.y + thing.rect.h)) + ROW_GAP
  let above = at.y
  for (let hits = inTheWay(above); hits.length > 0; hits = inTheWay(above)) above = Math.min(...hits.map((thing) => thing.rect.y)) - ROW_GAP - size.h

  return below - at.y <= at.y - above ? { x: at.x, y: below } : { x: at.x, y: above }
}

// A detail frame is a container, not an obstacle. Try the first row, then the
// space below each occupied row. Leave room for the title and connection handles.
export function spaceInFrame(model: Model, frameId: string, size: { w: number; h: number }): Point | undefined {
  const placed = onCanvas(model)
  const frame = placed.find((item) => item.id === frameId)
  if (!frame || frame.locked) return undefined
  const { x, y, w, h } = frame.rect
  if (size.w + 2 * CLEARANCE > w) return undefined
  const occupied = placed.filter((item) => item !== frame && shareCanvas(item.rect, frame.rect))
  const rows = [y + ROW_GAP, ...occupied.map(({ rect }) => rect.y + rect.h + ROW_GAP)]
  for (const top of rows.sort((a, b) => a - b)) {
    if (top < y + ROW_GAP || top + size.h + CLEARANCE > y + h) continue
    const at = { x: x + (w - size.w) / 2, y: top }
    if (!occupied.some((item) => shareCanvas(grown({ ...at, ...size }, CLEARANCE), item.rect))) return at
  }
  return undefined
}

/**
 * Where a new block of a type goes to sit beside another: to its right on the same row, or further
 * down or up when something is already there. Nothing when the block is not in the diagram.
 */
export function besideBlock(model: Model, id: string, type: string, packs: readonly PackManifest[], name?: string): Point | undefined {
  if (!model.nodes.some((thing) => thing.id === id)) return undefined
  const joined = storedOf(model, id)
  const at = absoluteOf(model, id)
  return clearAt(model, { x: at.x + joined.w + BESIDE_GAP, y: at.y }, startSizeOf(model, packs, type, name), id)
}

/**
 * Moves blocks and groups so that nothing sits on top of anything else. What comes later in the
 * file moves down below what it landed on, with a gap. Locked things stay where they are, so the
 * others move around them; what covers a locked thing and cannot move is left as it is. A group
 * takes what is inside it along, so only its own position changes. The model given is left as it
 * was, and it is returned untouched when nothing needs to move.
 */
export function separateOverlaps(model: Model): Model {
  const placed = onCanvas(model)
  // What has been placed already, starting with the things that stay put. Each thing in turn goes below whatever it lands on.
  const placedAlready = placed.filter((thing) => thing.locked)
  const moved: { id: string; by: number }[] = []

  for (const thing of placed) {
    if (thing.locked) continue
    const start = thing.rect.y
    // Each move goes further down, so nothing in the way is hit twice and this ends.
    for (let hit = inTheWayOf(thing, placedAlready); hit; hit = inTheWayOf(thing, placedAlready)) {
      thing.rect.y = hit.rect.y + hit.rect.h + SEPARATION_GAP
    }
    const by = thing.rect.y - start
    if (by > 0) {
      moved.push({ id: thing.id, by })
      // Everything inside a group that moved has moved with it.
      for (const inner of placed) {
        if (inner.within.has(thing.id)) inner.rect.y += by
      }
    }
    placedAlready.push(thing)
  }

  if (moved.length === 0) return model
  return moveBlocks(
    model,
    moved.map(({ id, by }) => {
      const { x, y } = storedOf(model, id)
      return { id, x, y: y + by }
    }),
  )
}

/** The first thing already placed that this one covers, other than a group it is inside or that is inside it. */
function inTheWayOf(thing: Placed, placedAlready: readonly Placed[]): Placed | undefined {
  return placedAlready.find((other) => !nested(thing, other) && shareCanvas(thing.rect, other.rect))
}
