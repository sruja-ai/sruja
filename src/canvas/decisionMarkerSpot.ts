import type { Route } from './routing.ts'

/*
 * Pure marker geometry kept out of the lazy decision-check chunk so FlowEdge stays tiny at startup
 * (#1125). Keeps decision markers clear of both endpoints and any paired question badge.
 */

/** Center-to-center spacing (in canvas units) so adjacent badge and decision marker hit targets never overlap at any zoom. */
export function pairedMarkerOffset(zoom = 1): number {
  return Math.max(26, Math.ceil(36 / Math.max(zoom, 0.25)))
}

/** Hit-circle radius capped below half the paired marker spacing so adjacent taps always hit the intended target. */
export function pairedMarkerHitRadius(baseReach: number, hasPair: boolean, zoom = 1): number {
  return hasPair ? Math.min(baseReach, Math.floor(pairedMarkerOffset(zoom) / 2) - 1) : baseReach
}

/** Picks a canvas position for the decision marker that stays clear of both endpoints and any existing question badge. */
export function decisionMarkerPoint(route: Route, hasBadge: boolean, zoom = 1): { x: number; y: number } {
  const start = route.points[0]
  const end = route.points[route.points.length - 1]
  const mid = midpointOf(route.points)
  const clearOfEnds = (pt: { x: number; y: number }): { x: number; y: number } => {
    if (!start || !end) return pt
    const span = Math.hypot(end.x - start.x, end.y - start.y)
    if (span < 48) return mid
    if (Math.hypot(pt.x - start.x, pt.y - start.y) < 20 || Math.hypot(pt.x - end.x, pt.y - end.y) < 20) return mid
    return pt
  }

  if (route.badge) {
    const bx = route.badge.x + route.badge.w / 2
    const by = route.badge.y + route.badge.h / 2
    if (!hasBadge) return clearOfEnds({ x: bx, y: by })
    const offset = pairedMarkerOffset(zoom)
    const left = { x: bx - offset, y: by }
    const right = { x: bx + offset, y: by }
    if (start && end) {
      const leftClear = Math.min(Math.hypot(left.x - start.x, left.y - start.y), Math.hypot(left.x - end.x, left.y - end.y))
      const rightClear = Math.min(Math.hypot(right.x - start.x, right.y - start.y), Math.hypot(right.x - end.x, right.y - end.y))
      return rightClear >= leftClear ? right : left
    }
    return right
  }

  if (route.label) return clearOfEnds({ x: route.label.x + route.label.w / 2, y: route.label.y - 16 })
  return clearOfEnds({ x: mid.x, y: mid.y - 18 })
}

function midpointOf(points: Route['points']): { x: number; y: number } {
  if (points.length === 0) return { x: 0, y: 0 }
  if (points.length === 1) return points[0]!
  let total = 0
  for (let i = 1; i < points.length; i++) {
    total += Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y)
  }
  const half = total / 2
  let seen = 0
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!
    const b = points[i]!
    const len = Math.hypot(b.x - a.x, b.y - a.y)
    if (seen + len >= half && len > 0) {
      const t = (half - seen) / len
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }
    }
    seen += len
  }
  return points[Math.floor(points.length / 2)]!
}
