import type { Point } from '../model/ops.ts'
import type { Route } from './routing.ts'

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

/** The commands a route's path is written with, and how many numbers one of their coordinate sets takes. */
const ARITY: Record<string, number> = { M: 2, L: 2, Q: 4, C: 6 }

/** How far a curve's controls may sit off the chord that stands for them, in world units, and how deep a curve may be cut in half. */
const FLATNESS = 0.25
const MAX_DEPTH = 12

const PATH_TOKEN = /([A-Za-z])|(-?\d+(?:\.\d+)?)/g

/** One command of a path: its letter, and the numbers of the coordinate set it is written with. */
type PathCommand = { letter: string; numbers: number[] }

/**
 * Reads the commands of a path, each with its one coordinate set: the router writes every set
 * behind its own letter, and no other letters, so anything else is a path that cannot be walked.
 */
function commandsOf(d: string): PathCommand[] {
  const commands: PathCommand[] = []
  let letter: string | null = null
  let numbers: number[] = []
  const seal = (): void => {
    if (letter !== null && numbers.length === ARITY[letter]) commands.push({ letter, numbers })
  }
  for (const [, word, digits] of d.matchAll(PATH_TOKEN)) {
    if (word !== undefined) {
      if (!(word in ARITY)) throw new Error(`pointAlongRoute: unsupported command "${word}"`)
      seal()
      letter = word
      numbers = []
      continue
    }
    if (letter !== null) numbers.push(Number(digits))
  }
  seal()
  return commands
}

/** The point this share of the way from `from` to `to`. */
const between = (from: Point, to: Point, share: number): Point => ({ x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share })

/** How far a point sits from the chord from `from` to `to`: a curve whose controls all hide this close to the chord is stood for by the chord alone. */
function offChord(point: Point, from: Point, to: Point): number {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const lengthSq = dx * dx + dy * dy
  if (lengthSq === 0) return Math.hypot(point.x - from.x, point.y - from.y)
  const share = clamp(((point.x - from.x) * dx + (point.y - from.y) * dy) / lengthSq, 0, 1)
  return Math.hypot(point.x - from.x - dx * share, point.y - from.y - dy * share)
}

/**
 * The pieces of one curve, cut in half until every control sits within the flatness of its chord,
 * de Casteljau's way, so each piece joins the curve where it cuts it. A flat curve stands for
 * itself: a chord reads within the flatness everywhere, so a browser walking the curve by distance
 * is met within a fraction of a unit at every share of the way.
 */
function flattenCurve(from: Point, controls: readonly Point[], to: Point, depth: number, points: Point[]): void {
  if (depth === 0 || controls.every((control) => offChord(control, from, to) <= FLATNESS)) {
    points.push(to)
    return
  }
  if (controls.length === 1) {
    const control = controls[0]!
    const into = between(from, control, 0.5)
    const outOf = between(control, to, 0.5)
    const at = between(into, outOf, 0.5)
    flattenCurve(from, [into], at, depth - 1, points)
    flattenCurve(at, [outOf], to, depth - 1, points)
    return
  }
  const first = controls[0]!
  const second = controls[1]!
  const into = between(from, first, 0.5)
  const middle = between(first, second, 0.5)
  const outOf = between(second, to, 0.5)
  const nearIn = between(into, middle, 0.5)
  const nearOut = between(middle, outOf, 0.5)
  const at = between(nearIn, nearOut, 0.5)
  flattenCurve(from, [into, nearIn], at, depth - 1, points)
  flattenCurve(at, [nearOut, outOf], to, depth - 1, points)
}

/** The corners and curves of a path as one chain of straight pieces: every curve flattened where its bow stands proud, so the whole can be walked like a polyline. */
export function flattened(d: string): Point[] {
  const points: Point[] = []
  let at: Point | null = null
  const read = (numbers: readonly number[], index: number): Point => ({ x: numbers[index * 2]!, y: numbers[index * 2 + 1]! })
  for (const { letter, numbers } of commandsOf(d)) {
    if (letter === 'M' || letter === 'L') {
      at = read(numbers, 0)
      points.push(at)
      continue
    }
    if (at === null) continue
    const to = read(numbers, letter === 'Q' ? 1 : 2)
    flattenCurve(at, letter === 'Q' ? [read(numbers, 0)] : [read(numbers, 0), read(numbers, 1)], to, MAX_DEPTH, points)
    at = to
  }
  return points
}

/**
 * Returns the world point at normalized arc-length fraction `t` (0..1) along the way a connection is
 * drawn, its round corners and curved lines included: read from the path itself, so the point is
 * where a browser lays anything that travels it. Fewer than two corners has nowhere to go, and
 * stands at `points[0]` as `pointAlongPolyline` does.
 */
export function pointAlongRoute(route: Pick<Route, 'd' | 'points'>, t: number): Point {
  if (route.points.length < 2) return pointAlongPolyline(route.points, t)
  const flat = flattened(route.d)
  return pointAlongPolyline(flat.length === 0 ? route.points : flat, t)
}
