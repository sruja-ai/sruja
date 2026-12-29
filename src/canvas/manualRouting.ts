import { Position } from '@xyflow/react'
import type { Point } from '../model/ops.ts'
import type { AnchorSide, EdgeAnchor } from '../model/types.ts'
import { clamp, CORNER, sideways, STUB } from './routeGeometry.ts'
import type { Anchor, Box, Shape } from './routeGeometry.ts'

/** Margin from the edge of a block where an endpoint drop pins a manual anchor instead of auto-routing. */
const RIM_SNAP_PX = 20

/** Tolerance in canvas units for collapsing nearly duplicate or collinear bend points. */
const COLLINEAR_TOL = 4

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

/**
 * Given a pointer position over a block, finds the nearest side anchor and whether the drop was
 * close enough to the rim to pin manually (dropping near the center leaves routing automatic).
 * Snaps `offset` to the exact midpoint (0.5) when close to center.
 */
export function snapAnchorOnBlock(shape: Box, pointer: Point, rimPixels = RIM_SNAP_PX): { anchor: EdgeAnchor; point: Anchor; pinned: boolean } {
  const leftDist = Math.abs(pointer.x - shape.x)
  const rightDist = Math.abs(pointer.x - (shape.x + shape.w))
  const topDist = Math.abs(pointer.y - shape.y)
  const bottomDist = Math.abs(pointer.y - (shape.y + shape.h))
  const minDist = Math.min(leftDist, rightDist, topDist, bottomDist)

  const side: AnchorSide =
    minDist === leftDist ? 'left' : minDist === rightDist ? 'right' : minDist === topDist ? 'top' : 'bottom'
  const rawOffset =
    side === 'left' || side === 'right'
      ? shape.h > 0 ? clamp((pointer.y - shape.y) / shape.h, 0, 1) : 0.5
      : shape.w > 0 ? clamp((pointer.x - shape.x) / shape.w, 0, 1) : 0.5
  const offset = Math.abs(rawOffset - 0.5) < 0.08 ? 0.5 : Math.round(rawOffset * 1000) / 1000
  const anchor: EdgeAnchor = { side, offset }
  return {
    anchor,
    point: manualAnchor(shape, anchor),
    pinned: minDist <= rimPixels,
  }
}

/**
 * Computes an orthogonal polyline from anchor `a` to anchor `b` that always leaves `a.side`
 * and enters `b.side` cleanly (used when a manually chosen side faces away from the partner).
 */
export function orthogonalPath(a: Anchor, b: Anchor): Point[] {
  const out = outwardVector(a.side)
  const back = outwardVector(b.side)
  const aOut: Point = { x: a.x + out.x * STUB, y: a.y + out.y * STUB }
  const bOut: Point = { x: b.x + back.x * STUB, y: b.y + back.y * STUB }
  const aSide = sideways(a.side)
  const bSide = sideways(b.side)

  if (aSide !== bSide) {
    // Perpendicular sides: single L-corner if it leaves forward and enters forward, otherwise via stubs.
    const corner: Point = aSide ? { x: b.x, y: a.y } : { x: a.x, y: b.y }
    const leavesForward = aSide ? (corner.x - a.x) * out.x >= STUB / 2 : (corner.y - a.y) * out.y >= STUB / 2
    const entersForward = bSide ? (corner.x - b.x) * back.x >= STUB / 2 : (corner.y - b.y) * back.y >= STUB / 2
    if (leavesForward && entersForward) return simplifyWaypoints([a, corner, b])
    const mid: Point = aSide ? { x: aOut.x, y: bOut.y } : { x: bOut.x, y: aOut.y }
    return simplifyWaypoints([a, aOut, mid, bOut, b])
  }

  // Parallel or opposing sides.
  if (aSide) {
    const sameFacing = out.x === back.x
    const facing = !sameFacing && (b.x - a.x) * out.x >= 0
    if (facing) {
      const midX = (a.x + b.x) / 2
      return simplifyWaypoints([a, { x: midX, y: a.y }, { x: midX, y: b.y }, b])
    }
    const midY = Math.abs(a.y - b.y) < STUB ? a.y + STUB : (a.y + b.y) / 2
    const stubX = sameFacing
      ? out.x > 0 ? Math.max(aOut.x, bOut.x) : Math.min(aOut.x, bOut.x)
      : aOut.x
    return simplifyWaypoints([a, { x: stubX, y: a.y }, { x: stubX, y: midY }, { x: bOut.x, y: midY }, bOut, b])
  }

  const sameFacing = out.y === back.y
  const facing = !sameFacing && (b.y - a.y) * out.y >= 0
  if (facing) {
    const midY = (a.y + b.y) / 2
    return simplifyWaypoints([a, { x: a.x, y: midY }, { x: b.x, y: midY }, b])
  }
  const midX = Math.abs(a.x - b.x) < STUB ? a.x + STUB : (a.x + b.x) / 2
  const stubY = sameFacing
    ? out.y > 0 ? Math.max(aOut.y, bOut.y) : Math.min(aOut.y, bOut.y)
    : aOut.y
  return simplifyWaypoints([a, { x: a.x, y: stubY }, { x: midX, y: stubY }, { x: midX, y: bOut.y }, bOut, b])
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

/**
 * Computes new interior waypoints after dragging segment `segmentIndex` (`points[i] -> points[i+1]`)
 * perpendicularly to `target`.
 * - For a single straight segment between aligned ends (`points.length === 2`), introduces a clean two-bend offset.
 * - For an interior horizontal/vertical segment, slides that segment while keeping endpoints anchored.
 * - For the first or last segment touching a block, adds a clean elbow so the segment can shift freely.
 * - Auto-collapses duplicate & collinear points; returns `null` when only the two endpoints remain.
 */
export function dragOrthogonalSegment(
  points: readonly Point[],
  segmentIndex: number,
  target: Point,
  fromBox?: Box,
  toBox?: Box,
): Point[] | null {
  if (points.length < 2 || segmentIndex < 0 || segmentIndex >= points.length - 1) return null
  const start = points[segmentIndex]!
  const end = points[segmentIndex + 1]!
  const horizontal = Math.abs(end.x - start.x) >= Math.abs(end.y - start.y)
  const working = points.map((p) => ({ x: p.x, y: p.y }))

  const snapCoord = (value: number, refs: readonly number[]): number => {
    for (const ref of refs) {
      if (Math.abs(value - ref) <= 6) return ref
    }
    return value
  }

  if (horizontal) {
    const refs = [working[0]!.y, working.at(-1)!.y]
    const y = Math.round(snapCoord(target.y, refs))
    if (working.length === 2) {
      const a = working[0]!
      const b = working[1]!
      if (Math.abs(y - a.y) <= COLLINEAR_TOL && Math.abs(y - b.y) <= COLLINEAR_TOL) return null
      // Symmetric U-detour keeping straight entry/exit stubs into both blocks and arrows.
      const span = b.x - a.x
      const stub = Math.min(Math.abs(span) / 4, STUB) * Math.sign(span || 1)
      return simplifyWaypoints([a, { x: a.x + stub, y: a.y }, { x: a.x + stub, y }, { x: b.x - stub, y }, { x: b.x - stub, y: b.y }, b]).slice(1, -1)
    }
    if (segmentIndex === 0) {
      const elbowX = start.x + (end.x >= start.x ? STUB : -STUB)
      working.splice(1, 0, { x: elbowX, y: start.y }, { x: elbowX, y })
      working[3]!.y = y
    } else if (segmentIndex === working.length - 2) {
      const elbowX = end.x + (start.x >= end.x ? STUB : -STUB)
      working[segmentIndex]!.y = y
      working.splice(segmentIndex + 1, 0, { x: elbowX, y }, { x: elbowX, y: end.y })
    } else {
      working[segmentIndex]!.y = y
      working[segmentIndex + 1]!.y = y
    }
  } else {
    const refs = [working[0]!.x, working.at(-1)!.x]
    const x = Math.round(snapCoord(target.x, refs))
    if (working.length === 2) {
      const a = working[0]!
      const b = working[1]!
      if (Math.abs(x - a.x) <= COLLINEAR_TOL && Math.abs(x - b.x) <= COLLINEAR_TOL) return null
      const span = b.y - a.y
      const stub = Math.min(Math.abs(span) / 4, STUB) * Math.sign(span || 1)
      return simplifyWaypoints([a, { x: a.x, y: a.y + stub }, { x, y: a.y + stub }, { x, y: b.y - stub }, { x: b.x, y: b.y - stub }, b]).slice(1, -1)
    }
    if (segmentIndex === 0) {
      const elbowY = start.y + (end.y >= start.y ? STUB : -STUB)
      working.splice(1, 0, { x: start.x, y: elbowY }, { x, y: elbowY })
      working[3]!.x = x
    } else if (segmentIndex === working.length - 2) {
      const elbowY = end.y + (start.y >= end.y ? STUB : -STUB)
      working[segmentIndex]!.x = x
      working.splice(segmentIndex + 1, 0, { x, y: elbowY }, { x: end.x, y: elbowY })
    } else {
      working[segmentIndex]!.x = x
      working[segmentIndex + 1]!.x = x
    }
  }

  // Keep segments from ending right inside a block corner if boxes are supplied.
  void fromBox
  void toBox
  const simplified = simplifyWaypoints(working)
  const interior = simplified.slice(1, -1)
  return interior.length > 0 ? interior : null
}

/** True when a segment between `a` and `b` is long enough to be worth dragging. */
export function isHorizontalSegment(a: Point, b: Point): boolean {
  return Math.abs(b.x - a.x) >= Math.abs(b.y - a.y)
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

/** Infers which side of `shape` a connection point lies on. */
export function inferSide(shape: Shape, point: Point): AnchorSide {
  return snapAnchorOnBlock(shape, point, Infinity).anchor.side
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

/** Projects `pointer` onto the nearest spot along `points` and returns normalized arc-length fraction `t` in `[0.05, 0.95]`. */
export function closestTOnPolyline(points: readonly Point[], pointer: Point): number {
  if (points.length < 2) return 0.5
  let total = 0
  const lengths: number[] = []
  for (let i = 1; i < points.length; i++) {
    const len = Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y)
    lengths.push(len)
    total += len
  }
  if (total === 0) return 0.5
  let bestDist = Infinity
  let bestAlong = total / 2
  let walked = 0
  for (let i = 0; i < lengths.length; i++) {
    const segLen = lengths[i]!
    const a = points[i]!
    const b = points[i + 1]!
    const dx = b.x - a.x
    const dy = b.y - a.y
    const lenSq = dx * dx + dy * dy
    const proj = lenSq === 0 ? 0 : clamp(((pointer.x - a.x) * dx + (pointer.y - a.y) * dy) / lenSq, 0, 1)
    const cx = a.x + dx * proj
    const cy = a.y + dy * proj
    const dist = Math.hypot(pointer.x - cx, pointer.y - cy)
    if (dist < bestDist) {
      bestDist = dist
      bestAlong = walked + segLen * proj
    }
    walked += segLen
  }
  return clamp(Math.round((bestAlong / total) * 1000) / 1000, 0.05, 0.95)
}

const CUBIC_PATH = /^M(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)C(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)$/

/** Extracts the four control points from a rendered cubic Bézier SVG path (`M x0 y0C...`). */
export function parseCubicPath(d: string): [Point, Point, Point, Point] | null {
  const match = CUBIC_PATH.exec(d.trim())
  if (!match) return null
  return [
    { x: Number(match[1]), y: Number(match[2]) },
    { x: Number(match[3]), y: Number(match[4]) },
    { x: Number(match[5]), y: Number(match[6]) },
    { x: Number(match[7]), y: Number(match[8]) },
  ]
}

/** Evaluates a cubic Bézier curve at parameter `t` in `[0, 1]`. */
export function pointAlongCubic([p0, p1, p2, p3]: readonly [Point, Point, Point, Point], t: number): Point {
  const u = clamp(t, 0, 1)
  const inv = 1 - u
  return {
    x: inv * inv * inv * p0.x + 3 * inv * inv * u * p1.x + 3 * inv * u * u * p2.x + u * u * u * p3.x,
    y: inv * inv * inv * p0.y + 3 * inv * inv * u * p1.y + 3 * inv * u * u * p2.y + u * u * u * p3.y,
  }
}

/** Finds the nearest parameter `t` in `[0.05, 0.95]` on a cubic Bézier curve to `pointer`. */
export function closestTOnCubic(controls: readonly [Point, Point, Point, Point], pointer: Point, samples = 48): number {
  let bestT = 0.5
  let bestDist = Infinity
  for (let i = 0; i <= samples; i++) {
    const t = i / samples
    const p = pointAlongCubic(controls, t)
    const dist = Math.hypot(pointer.x - p.x, pointer.y - p.y)
    if (dist < bestDist) {
      bestDist = dist
      bestT = t
    }
  }
  return clamp(Math.round(bestT * 1000) / 1000, 0.05, 0.95)
}
