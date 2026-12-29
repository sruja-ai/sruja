import { Position } from '@xyflow/react'
import type { Point } from '../model/ops.ts'
import type { AnchorSide, EdgeAnchor } from '../model/types.ts'
import { clamp, CORNER, sideways, STUB } from './routeGeometry.ts'
import type { Anchor, Box } from './routeGeometry.ts'

/** Tolerance in canvas units for collapsing nearly duplicate or collinear bend points. */
export const COLLINEAR_TOL = 4

export function sideToPosition(side: AnchorSide): Position {
  switch (side) {
    case 'top':
      return Position.Top
    case 'right':
      return Position.Right
    case 'bottom':
      return Position.Bottom
    case 'left':
      return Position.Left
  }
}

export function positionToSide(position: Position): AnchorSide {
  switch (position) {
    case Position.Top:
      return 'top'
    case Position.Right:
      return 'right'
    case Position.Bottom:
      return 'bottom'
    case Position.Left:
      return 'left'
  }
}

/**
 * Resolves a manual `EdgeAnchor` onto a block's rectangle.
 * `offset` runs left-to-right on top/bottom edges and top-to-bottom on left/right edges, defaulting to midpoint (0.5).
 */
export function manualAnchor(shape: Box, anchor: EdgeAnchor): Anchor {
  const side = sideToPosition(anchor.side)
  const ratio = anchor.offset === undefined || !Number.isFinite(anchor.offset) ? 0.5 : clamp(anchor.offset, 0, 1)
  if (sideways(side)) {
    const low = shape.y + CORNER
    const high = shape.y + shape.h - CORNER
    const y = low <= high ? clamp(shape.y + shape.h * ratio, low, high) : shape.y + shape.h / 2
    return { x: side === Position.Left ? shape.x : shape.x + shape.w, y, side }
  }
  const low = shape.x + CORNER
  const high = shape.x + shape.w - CORNER
  const x = low <= high ? clamp(shape.x + shape.w * ratio, low, high) : shape.x + shape.w / 2
  return { x, y: side === Position.Top ? shape.y : shape.y + shape.h, side }
}

/** True if any axis-aligned segment crosses strictly inside `box` (touching the outline at an anchor is allowed). */
function segmentCrossesInterior(a: Point, b: Point, box: Box, inset = 1): boolean {
  const minX = box.x + inset
  const maxX = box.x + box.w - inset
  const minY = box.y + inset
  const maxY = box.y + box.h - inset
  if (minX >= maxX || minY >= maxY) return false
  if (Math.abs(a.y - b.y) < 0.5) {
    const y = (a.y + b.y) / 2
    if (y <= minY || y >= maxY) return false
    const lo = Math.min(a.x, b.x)
    const hi = Math.max(a.x, b.x)
    return hi > minX && lo < maxX
  }
  if (Math.abs(a.x - b.x) < 0.5) {
    const x = (a.x + b.x) / 2
    if (x <= minX || x >= maxX) return false
    const lo = Math.min(a.y, b.y)
    const hi = Math.max(a.y, b.y)
    return hi > minY && lo < maxY
  }
  return false
}

export function pathClearsBoxes(points: readonly Point[], boxes: readonly Box[]): boolean {
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!
    const b = points[i]!
    for (const box of boxes) {
      if (segmentCrossesInterior(a, b, box)) return false
    }
  }
  return true
}

function polylineLength(points: readonly Point[]): number {
  let total = 0
  for (let i = 1; i < points.length; i++) {
    total += Math.abs(points[i]!.x - points[i - 1]!.x) + Math.abs(points[i]!.y - points[i - 1]!.y)
  }
  return total
}

/** Largest stub up to `STUB` that steps out from `anchor` without entering the interior of `other`. */
function adaptiveStub(anchor: Anchor, other: Box | undefined): number {
  if (!other) return STUB
  const out = outwardVector(anchor.side)
  const inside = (v: number, lo: number, hi: number) => v > lo + 1 && v < hi - 1
  const gap = out.x
    ? inside(anchor.y, other.y, other.y + other.h) ? (out.x > 0 ? other.x - anchor.x : anchor.x - other.x - other.w) : -1
    : inside(anchor.x, other.x, other.x + other.w) ? (out.y > 0 ? other.y - anchor.y : anchor.y - other.y - other.h) : -1
  return gap >= 0 ? Math.max(2, Math.min(STUB, gap / 2)) : STUB
}

/**
 * Computes an orthogonal polyline from anchor `a` to anchor `b` that leaves `a.side` outward,
 * enters `b.side` from outside, and routes cleanly around `fromBox`/`toBox` — adapting stub
 * lengths when the gap between the two blocks is narrower than `STUB`.
 */
export function orthogonalPath(a: Anchor, b: Anchor, fromBox?: Box, toBox?: Box): Point[] {
  const out = outwardVector(a.side)
  const back = outwardVector(b.side)
  const stubA = adaptiveStub(a, toBox)
  const stubB = adaptiveStub(b, fromBox)
  const aOut: Point = { x: a.x + out.x * stubA, y: a.y + out.y * stubA }
  const bOut: Point = { x: b.x + back.x * stubB, y: b.y + back.y * stubB }
  const aSide = sideways(a.side)
  const bSide = sideways(b.side)
  const obstacles = [fromBox, toBox].filter((box): box is Box => Boolean(box))

  const candidates: Point[][] = []
  const propose = (raw: Point[]) => {
    // Use near-exact collinearity so short adaptive stubs in tight gaps never collapse into diagonals.
    const clean = simplifyWaypoints(raw, 0.01)
    if (clean.length >= 2) candidates.push(clean)
  }

  if (aSide !== bSide) {
    const corner: Point = aSide ? { x: b.x, y: a.y } : { x: a.x, y: b.y }
    const leavesForward = aSide ? (corner.x - a.x) * out.x >= stubA / 2 : (corner.y - a.y) * out.y >= stubA / 2
    const entersForward = bSide ? (corner.x - b.x) * back.x >= stubB / 2 : (corner.y - b.y) * back.y >= stubB / 2
    if (leavesForward && entersForward) propose([a, corner, b])
    const mid: Point = aSide ? { x: aOut.x, y: bOut.y } : { x: bOut.x, y: aOut.y }
    propose([a, aOut, mid, bOut, b])
  } else if (aSide) {
    const sameFacing = out.x === back.x
    const facing = !sameFacing && (b.x - a.x) * out.x >= 0
    if (facing) {
      const midX = (a.x + b.x) / 2
      propose([a, { x: midX, y: a.y }, { x: midX, y: b.y }, b])
    } else {
      const midY = Math.abs(a.y - b.y) < STUB ? a.y + STUB : (a.y + b.y) / 2
      const stubX = sameFacing ? (out.x > 0 ? Math.max(aOut.x, bOut.x) : Math.min(aOut.x, bOut.x)) : aOut.x
      propose([a, { x: stubX, y: a.y }, { x: stubX, y: midY }, { x: bOut.x, y: midY }, bOut, b])
    }
  } else {
    const sameFacing = out.y === back.y
    const facing = !sameFacing && (b.y - a.y) * out.y >= 0
    if (facing) {
      const midY = (a.y + b.y) / 2
      propose([a, { x: a.x, y: midY }, { x: b.x, y: midY }, b])
    } else {
      const midX = Math.abs(a.x - b.x) < STUB ? a.x + STUB : (a.x + b.x) / 2
      const stubY = sameFacing ? (out.y > 0 ? Math.max(aOut.y, bOut.y) : Math.min(aOut.y, bOut.y)) : aOut.y
      propose([a, { x: a.x, y: stubY }, { x: midX, y: stubY }, { x: midX, y: bOut.y }, bOut, b])
    }
  }

  // Always offer outer-perimeter detour lanes (and horizontal/vertical corner escapes) when boxes are known.
  if (obstacles.length > 0) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
    for (const box of obstacles) {
      if (box.x < minX) minX = box.x
      if (box.y < minY) minY = box.y
      if (box.x + box.w > maxX) maxX = box.x + box.w
      if (box.y + box.h > maxY) maxY = box.y + box.h
    }
    minX -= STUB; minY -= STUB; maxX += STUB; maxY += STUB
    for (const laneY of [minY, maxY]) {
      propose([a, aOut, { x: aOut.x, y: laneY }, { x: bOut.x, y: laneY }, bOut, b])
      for (const laneX of [minX, maxX]) {
        propose([a, aOut, { x: aOut.x, y: laneY }, { x: laneX, y: laneY }, { x: laneX, y: bOut.y }, bOut, b])
        propose([a, aOut, { x: laneX, y: aOut.y }, { x: laneX, y: laneY }, { x: bOut.x, y: laneY }, bOut, b])
      }
    }
    for (const laneX of [minX, maxX]) {
      propose([a, aOut, { x: laneX, y: aOut.y }, { x: laneX, y: bOut.y }, bOut, b])
    }
  }

  const clear = candidates.filter((path) => pathClearsBoxes(path, obstacles))
  const pool = clear.length > 0 ? clear : candidates
  pool.sort((p1, p2) => polylineLength(p1) - polylineLength(p2) || p1.length - p2.length)
  return pool[0] ?? [a, b]
}

/** Ensures a manual polyline starts orthogonally into/out of its pinned points and removes redundant corners. */
export function simplifyWaypoints(points: readonly Point[], tolerance = COLLINEAR_TOL): Point[] {
  const deduped: Point[] = []
  for (const point of points) {
    const prev = deduped.at(-1)
    if (!prev || Math.hypot(point.x - prev.x, point.y - prev.y) > 0.5) deduped.push({ x: point.x, y: point.y })
  }
  const out: Point[] = []
  for (const point of deduped) {
    out.push(point)
    while (out.length >= 3) {
      const c = out[out.length - 1]!
      const b = out[out.length - 2]!
      const a = out[out.length - 3]!
      const alignedX = Math.abs(a.x - b.x) <= tolerance && Math.abs(b.x - c.x) <= tolerance
      const alignedY = Math.abs(a.y - b.y) <= tolerance && Math.abs(b.y - c.y) <= tolerance
      if (alignedX || alignedY) out.splice(out.length - 2, 1)
      else break
    }
  }
  return out
}

function outwardVector(side: Position): Point {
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

/** Returns the world point at normalized arc-length fraction `t` (0..1) along a polyline. */
export function pointAlongPolyline(points: readonly Point[], t: number): Point {
  if (points.length === 0) return { x: 0, y: 0 }
  if (points.length === 1) return { ...points[0]! }
  const clamped = clamp(t, 0, 1)
  const lengths: number[] = []
  let total = 0
  for (let i = 1; i < points.length; i++) {
    const len = Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y)
    lengths.push(len)
    total += len
  }
  if (total === 0) return { ...points[0]! }
  let remaining = clamped * total
  for (let i = 0; i < lengths.length; i++) {
    const segLen = lengths[i]!
    if (remaining <= segLen || i === lengths.length - 1) {
      const ratio = segLen === 0 ? 0 : remaining / segLen
      const a = points[i]!
      const b = points[i + 1]!
      return { x: a.x + (b.x - a.x) * ratio, y: a.y + (b.y - a.y) * ratio }
    }
    remaining -= segLen
  }
  return { ...points.at(-1)! }
}
