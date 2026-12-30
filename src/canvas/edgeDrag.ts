import type { Point } from '../model/ops.ts'
import type { AnchorSide, EdgeAnchor } from '../model/types.ts'

type Box = { x: number; y: number; w: number; h: number }

/** Margin from the edge of a block where an endpoint drop pins a manual anchor instead of auto-routing. */
const RIM_SNAP_PX = 20
const CORNER = 12
const STUB = 28
const COLLINEAR_TOL = 4

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value))

function pointOnSide(shape: Box, anchor: EdgeAnchor): Point {
  const ratio = anchor.offset === undefined || !Number.isFinite(anchor.offset) ? 0.5 : clamp(anchor.offset, 0, 1)
  if (anchor.side === 'left' || anchor.side === 'right') {
    const low = shape.y + CORNER
    const high = shape.y + shape.h - CORNER
    const y = low <= high ? clamp(shape.y + shape.h * ratio, low, high) : shape.y + shape.h / 2
    return { x: anchor.side === 'left' ? shape.x : shape.x + shape.w, y }
  }
  const low = shape.x + CORNER
  const high = shape.x + shape.w - CORNER
  const x = low <= high ? clamp(shape.x + shape.w * ratio, low, high) : shape.x + shape.w / 2
  return { x, y: anchor.side === 'top' ? shape.y : shape.y + shape.h }
}

function simplify(points: readonly Point[], tol = COLLINEAR_TOL): Point[] {
  const out: Point[] = []
  for (const pt of points) {
    const prev = out.at(-1)
    if (prev && Math.hypot(pt.x - prev.x, pt.y - prev.y) <= tol) {
      if (out.length > 1) out[out.length - 1] = { x: pt.x, y: pt.y }
      continue
    }
    out.push({ x: pt.x, y: pt.y })
    while (out.length >= 3) {
      const a = out[out.length - 3]!
      const b = out[out.length - 2]!
      const c = out[out.length - 1]!
      const alignedX = Math.abs(a.x - b.x) <= tol && Math.abs(b.x - c.x) <= tol
      const alignedY = Math.abs(a.y - b.y) <= tol && Math.abs(b.y - c.y) <= tol
      if (alignedX || alignedY) out.splice(out.length - 2, 1)
      else break
    }
  }
  return out
}

/**
 * Given a pointer position over a block, finds the nearest side anchor and whether the drop was
 * close enough to the rim to pin manually (dropping near the center leaves routing automatic).
 * Snaps `offset` to the exact midpoint (0.5) when close to center.
 */
export function snapAnchorOnBlock(shape: Box, pointer: Point, rimPixels = RIM_SNAP_PX): { anchor: EdgeAnchor; point: Point; pinned: boolean } {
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
  return { anchor, point: pointOnSide(shape, anchor), pinned: minDist <= rimPixels }
}

/**
 * Computes the updated interior waypoints after dragging one orthogonal segment toward `target`.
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
      const span = b.x - a.x
      const stub = Math.min(Math.abs(span) / 4, STUB) * Math.sign(span || 1)
      return simplify([a, { x: a.x + stub, y: a.y }, { x: a.x + stub, y }, { x: b.x - stub, y }, { x: b.x - stub, y: b.y }, b]).slice(1, -1)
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
      return simplify([a, { x: a.x, y: a.y + stub }, { x, y: a.y + stub }, { x, y: b.y - stub }, { x: b.x, y: b.y - stub }, b]).slice(1, -1)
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

  void fromBox
  void toBox
  const interior = simplify(working).slice(1, -1)
  return interior.length > 0 ? interior : null
}

/** True when a segment between `a` and `b` is horizontal or diagonal-horizontal. */
export function isHorizontalSegment(a: Point, b: Point): boolean {
  return Math.abs(b.x - a.x) >= Math.abs(b.y - a.y)
}
