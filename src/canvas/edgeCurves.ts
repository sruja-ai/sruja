import type { Point } from '../model/ops.ts'

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value))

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
