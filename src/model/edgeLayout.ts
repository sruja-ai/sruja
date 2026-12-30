import type { AnchorSide, EdgeAnchor, EdgeLayout, Model } from './types.ts'

/** Maximum manual bend points stored on a single connection. */
export const EDGE_WAYPOINT_LIMIT = 64

/** Maximum absolute coordinate magnitude accepted for a manual waypoint. */
export const EDGE_COORD_LIMIT = 1_000_000

const ANCHOR_SIDES: ReadonlySet<string> = new Set<AnchorSide>(['top', 'right', 'bottom', 'left'])

const roundOffset = (value: number): number => Math.round(Math.min(1, Math.max(0, value)) * 1000) / 1000
const roundCoord = (value: number): number => Math.round(value * 10) / 10

const validPoint = (value: unknown): value is { x: number; y: number } => {
  if (!value || typeof value !== 'object') return false
  const { x, y } = value as { x?: unknown; y?: unknown }
  return typeof x === 'number' && Number.isFinite(x) && Math.abs(x) <= EDGE_COORD_LIMIT && typeof y === 'number' && Number.isFinite(y) && Math.abs(y) <= EDGE_COORD_LIMIT
}

/**
 * Canonicalizes one anchor: keeps valid `side`, clamps `offset` to `[0, 1]` rounded to 3 decimal
 * places (left-to-right on top/bottom, top-to-bottom on left/right). Default when omitted is `0.5`.
 */
export function cleanEdgeAnchor(raw: unknown): EdgeAnchor | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const { side, offset } = raw as { side?: unknown; offset?: unknown }
  if (typeof side !== 'string' || !ANCHOR_SIDES.has(side)) return undefined
  if (typeof offset === 'number' && Number.isFinite(offset)) {
    return { side: side as AnchorSide, offset: roundOffset(offset) }
  }
  return { side: side as AnchorSide }
}

/**
 * Canonicalizes one connection's manual layout entry. Drops invalid or non-finite values, caps
 * coordinate magnitude and waypoint count, and returns `null` when nothing manual remains.
 */
export function cleanEdgeLayoutEntry(raw: unknown): EdgeLayout | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const { from, to, waypoints, labelAt } = raw as { from?: unknown; to?: unknown; waypoints?: unknown; labelAt?: unknown }
  const out: EdgeLayout = {}
  const cleanedFrom = cleanEdgeAnchor(from)
  const cleanedTo = cleanEdgeAnchor(to)
  if (cleanedFrom) out.from = cleanedFrom
  if (cleanedTo) out.to = cleanedTo
  if (Array.isArray(waypoints)) {
    const kept = waypoints
      .filter(validPoint)
      .slice(0, EDGE_WAYPOINT_LIMIT)
      .map(({ x, y }) => ({ x: roundCoord(x), y: roundCoord(y) }))
    if (kept.length > 0) out.waypoints = kept
  }
  if (typeof labelAt === 'number' && Number.isFinite(labelAt)) {
    out.labelAt = roundOffset(labelAt)
  }
  return out.from || out.to || out.waypoints || out.labelAt !== undefined ? out : null
}

/** Cleans a full `edgeLayout` map, keeping only entries for edges present in `edgeIds`. */
export function cleanEdgeLayout(raw: unknown, edgeIds: ReadonlySet<string>): Record<string, EdgeLayout> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const out: Record<string, EdgeLayout> = {}
  for (const [id, value] of Object.entries(raw)) {
    if (!edgeIds.has(id)) continue
    const cleaned = cleanEdgeLayoutEntry(value)
    if (cleaned) out[id] = cleaned
  }
  return Object.keys(out).length > 0 ? out : undefined
}

/** Swaps anchors and reverses waypoints when a connection's direction is reversed. */
export function reverseEdgeLayout(entry: EdgeLayout | undefined): EdgeLayout | null {
  if (!entry) return null
  const next: EdgeLayout = {}
  if (entry.to) next.from = entry.to
  if (entry.from) next.to = entry.from
  if (entry.waypoints && entry.waypoints.length > 0) next.waypoints = [...entry.waypoints].reverse()
  if (entry.labelAt !== undefined) next.labelAt = roundOffset(1 - entry.labelAt)
  return cleanEdgeLayoutEntry(next)
}

/** Shifts a connection's manual waypoints by `(dx, dy)` in world coordinates. */
export function translateEdgeWaypoints(entry: EdgeLayout | undefined, dx: number, dy: number): EdgeLayout | null {
  if (!entry || !entry.waypoints || entry.waypoints.length === 0 || (dx === 0 && dy === 0)) return entry ?? null
  return cleanEdgeLayoutEntry({
    ...entry,
    waypoints: entry.waypoints.map((point) => ({ x: point.x + dx, y: point.y + dy })),
  })
}

/**
 * Updates `model.edgeLayout` entries whose endpoints both moved by the exact same world-coordinate
 * delta `(dx, dy)`. Connections where only one end moved keep their anchors/waypoints untouched.
 */
export function translateSharedEdgeLayouts(
  model: Model,
  deltaByNode: ReadonlyMap<string, { dx: number; dy: number }>,
): Model {
  if (!model.edgeLayout || deltaByNode.size === 0) return model
  let changed = false
  const nextLayout: Record<string, EdgeLayout> = { ...model.edgeLayout }
  for (const edge of model.edges) {
    const entry = model.edgeLayout[edge.id]
    if (!entry?.waypoints?.length) continue
    const df = deltaByNode.get(edge.from)
    const dt = deltaByNode.get(edge.to)
    if (!df || !dt || df.dx !== dt.dx || df.dy !== dt.dy || (df.dx === 0 && df.dy === 0)) continue
    const shifted = translateEdgeWaypoints(entry, df.dx, df.dy)
    if (shifted) {
      nextLayout[edge.id] = shifted
      changed = true
    }
  }
  return changed ? { ...model, edgeLayout: nextLayout } : model
}
