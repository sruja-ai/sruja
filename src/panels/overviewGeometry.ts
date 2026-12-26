import { type ContextParticipant, type ContextRelation, type ContextRole } from './systemOverview.ts'

/*
 * Where the context's participants stand, and how the joins run between them. The map is a small
 * drawing of its own, so — like the canvas — it is measured in numbers here and drawn at those
 * sizes; the interface tokens have no say in the geometry, only in its colour and type.
 */

/** The column a role stands in: people, then their apps, the system, then what is outside it. */
export const COLUMN_OF: Record<ContextRole, number> = { person: 0, client: 1, system: 2, external: 3 }

export const NODE_W = 168
export const NODE_H = 64
export const GAP_X = 110
export const GAP_Y = 28
export const MARGIN = 16
/** The column the indirect participants move out to, one step beyond the direct ones. */
export const INDIRECT_COLUMN = 4

/** Spacing between parallel vertical tracks in a column gap (exceeds 16px hit diameter). */
export const GAP_TRACK_STEP = 18
export const GAP_TRACK_MARGIN = 19
export const GAP_TRACK_PAD = 18
/** Spacing between parallel long gutter runs (bottom/right channels). */
export const CHANNEL_STEP = 32
export const CHANNEL_SPAN_PAD = 24
/** Spacing between horizontal detour stubs / same-row skip tracks inside inter-row gaps. */
export const ROW_TRACK_STEP = 18
export const ROW_TRACK_MARGIN = 14
export const ROW_TRACK_PAD = 18
/** Maximum number of cached layouts across topology + width buckets. */
const LAYOUT_CACHE_LIMIT = 64
/** Maximum bidirectional ordering sweep rounds. */
export const MAX_ORDER_SWEEPS = 4

export type ContextLayoutNode = { id: string; x: number; y: number; w: number; h: number }

export type ContextLayoutEdge = {
  id: string
  from: string
  to: string
  /** The line to draw, first point at the participant it leaves, last at the one it reaches. */
  points: { x: number; y: number }[]
  control?: { x: number; y: number }
}

export type ContextLayout = {
  nodes: ContextLayoutNode[]
  edges: ContextLayoutEdge[]
  width: number
  height: number
}

/** Interval-reusing track allocator: assigns the lowest track whose occupied spans stay clear by `pad`. */
export class LaneAllocator {
  private readonly tracks: [number, number][][] = []
  private readonly pad: number

  constructor(pad: number) {
    this.pad = pad
  }

  alloc(a: number, b: number): number {
    const start = Math.min(a, b)
    const end = Math.max(a, b)
    for (let track = 0; track < this.tracks.length; track++) {
      const used = this.tracks[track]!
      if (used.every(([s, e]) => end + this.pad <= s || start >= e + this.pad)) {
        used.push([start, end])
        return track
      }
    }
    this.tracks.push([[start, end]])
    return this.tracks.length - 1
  }

  get count(): number {
    return this.tracks.length
  }
}

const layoutCache = new Map<string, ContextLayout>()

export function cacheKeyOf(mode: 'h' | 'v', participants: readonly ContextParticipant[], relations: readonly ContextRelation[], bucket: number): string {
  const nodes = participants.map((one) => [one.id, one.role, one.indirect ? 1 : 0])
  const edges = relations.map((one) => [one.id, one.from, one.to])
  return JSON.stringify([mode, bucket, nodes, edges])
}

function cloneLayout(layout: ContextLayout): ContextLayout {
  return {
    nodes: layout.nodes.map((node) => ({ ...node })),
    edges: layout.edges.map((edge) => ({
      ...edge,
      points: edge.points.map((point) => ({ ...point })),
      ...(edge.control ? { control: { ...edge.control } } : {}),
    })),
    width: layout.width,
    height: layout.height,
  }
}

export function readCache(key: string): ContextLayout | null {
  const hit = layoutCache.get(key)
  if (!hit) return null
  layoutCache.delete(key)
  layoutCache.set(key, hit)
  return cloneLayout(hit)
}

export function writeCache(key: string, layout: ContextLayout): void {
  if (layoutCache.has(key)) layoutCache.delete(key)
  else if (layoutCache.size >= LAYOUT_CACHE_LIMIT) {
    const oldest = layoutCache.keys().next().value
    if (oldest !== undefined) layoutCache.delete(oldest)
  }
  layoutCache.set(key, cloneLayout(layout))
}

export function longestColumnSize(participants: readonly ContextParticipant[]): number {
  const counts = [0, 0, 0, 0, 0]
  for (const one of participants) {
    const column = one.indirect && one.role === 'external' ? INDIRECT_COLUMN : COLUMN_OF[one.role]
    counts[column]! += 1
  }
  return Math.max(1, ...counts)
}

export function verticalCapacityOf(width: number): number {
  const spanX = Math.max((width > 0 ? width : 0) - MARGIN * 2, NODE_W)
  return Math.max(1, Math.floor((spanX + GAP_X) / (NODE_W + GAP_X)))
}

/** The zoom that shows the whole drawing in the room there is: the smaller of the room-to-drawing
    ratios, and never above one — a drawing that already fits is shown as it is drawn. */
export function fitOf(room: { width: number; height: number }, drawn: { width: number; height: number }): number {
  if (!(room.width > 0) || !(room.height > 0) || !(drawn.width > 0) || !(drawn.height > 0)) return 1
  return Math.min(1, room.width / drawn.width, room.height / drawn.height)
}

export function gapSpanWidth(trackCount: number): number {
  if (trackCount <= 0) return GAP_X
  return Math.max(GAP_X, (trackCount - 1) * GAP_TRACK_STEP + 2 * GAP_TRACK_MARGIN)
}

export function rowGapSpanHeight(trackCount: number): number {
  if (trackCount <= 0) return GAP_Y
  return Math.max(GAP_Y, (trackCount - 1) * ROW_TRACK_STEP + 2 * ROW_TRACK_MARGIN)
}

export function allocatorAt(map: Map<number, LaneAllocator>, key: number, pad: number): LaneAllocator {
  let alloc = map.get(key)
  if (!alloc) {
    alloc = new LaneAllocator(pad)
    map.set(key, alloc)
  }
  return alloc
}

export function riserX(node: ContextLayoutNode, turnIndex: number, total: number, preferRight: boolean): number {
  if (!preferRight) {
    const minX = node.x + 20
    const maxX = node.x + node.w - 20
    if (total <= 1) return (minX + maxX) / 2
    return minX + ((turnIndex + 1) / (total + 1)) * (maxX - minX)
  }
  const startX = node.x + node.w * 0.5 + node.w / 6
  const maxX = node.x + node.w - 14
  const step = total <= 1 ? 0 : Math.min(12, (maxX - startX) / (total - 1))
  return startX + turnIndex * step
}

// Assign offsets in drawing coordinates so reversing an edge never reverses its lane.
export function lanesOf(relations: readonly ContextRelation[]) {
  const pairs = new Map<string, string[]>()
  for (const { id, from, to } of relations) {
    const key = JSON.stringify([from, to].sort())
    const group = pairs.get(key) ?? []
    group.push(id)
    pairs.set(key, group)
  }
  const lanes = new Map<string, number>()
  for (const ids of pairs.values()) {
    ids.forEach((id, i) => lanes.set(id, (i - (ids.length - 1) / 2) * 32))
  }
  return lanes
}

/** The next turn on a group of lines: taken in order, wrapping when the group runs out of room. */
export function turn(lines: Map<unknown, number>, key: unknown): number {
  const at = lines.get(key) ?? 0
  lines.set(key, at + 1)
  return at
}

/** Every place the drawing puts ink: the boxes, each join's stretches, and the bulge of its curve. */
export function drawnBounds(nodes: readonly ContextLayoutNode[], edges: readonly ContextLayoutEdge[]) {
  const xs: number[] = []
  const ys: number[] = []
  for (const node of nodes) {
    xs.push(node.x, node.x + node.w)
    ys.push(node.y, node.y + node.h)
  }
  for (const edge of edges) {
    for (const point of edge.points) {
      xs.push(point.x)
      ys.push(point.y)
    }
    if (edge.control) {
      xs.push(edge.control.x)
      ys.push(edge.control.y)
    }
  }
  return { xs, ys }
}

/** Moves the whole drawing by what its routed points lack, so nothing sits nearer than the margin to
    the sheet's top or left, and a size taken after covers everything drawn. */
export function settle(nodes: ContextLayoutNode[], edges: ContextLayoutEdge[]): void {
  const before = drawnBounds(nodes, edges)
  const moveX = Math.max(0, MARGIN - Math.min(...before.xs))
  const moveY = Math.max(0, MARGIN - Math.min(...before.ys))
  if (!moveX && !moveY) return
  for (const node of nodes) {
    node.x += moveX
    node.y += moveY
  }
  for (const edge of edges) {
    for (const point of edge.points) {
      point.x += moveX
      point.y += moveY
    }
    if (edge.control) {
      edge.control.x += moveX
      edge.control.y += moveY
    }
  }
}

type Points = ContextLayoutEdge['points']

export function asEdge({ id, from, to }: ContextRelation, points: Points): ContextLayoutEdge {
  return { id, from, to, points }
}

function directControl(a: { x: number; y: number }, b: { x: number; y: number }, lane: number): { x: number; y: number } | undefined {
  if (!lane) return undefined
  const forward = a.x < b.x || (a.x === b.x && a.y <= b.y)
  const dx = forward ? b.x - a.x : a.x - b.x
  const dy = forward ? b.y - a.y : a.y - b.y
  const span = Math.hypot(dx, dy)
  const offset = 2 * lane
  if (span === 0) return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 + offset }
  // Offset along the canonical unit normal so reversing an edge never flips its lane and
  // diagonal reciprocal pairs separate by the full lane width instead of sliding along the chord.
  return {
    x: (a.x + b.x) / 2 + (-dy / span) * offset,
    y: (a.y + b.y) / 2 + (dx / span) * offset,
  }
}

export function directEdge(relation: ContextRelation, points: Points, lane: number) {
  const edge = asEdge(relation, points)
  const control = directControl(points[0]!, points[1]!, lane)
  if (control) edge.control = control
  return edge
}

/** Whether the straight line between two points enters the open interior of a box (exact Liang–Barsky clipping). */
function segmentMeets(box: ContextLayoutNode, first: { x: number; y: number }, last: { x: number; y: number }): boolean {
  const dx = last.x - first.x
  const dy = last.y - first.y
  const checks: [number, number][] = [
    [-dx, first.x - box.x],
    [dx, box.x + box.w - first.x],
    [-dy, first.y - box.y],
    [dy, box.y + box.h - first.y],
  ]
  let t0 = 0
  let t1 = 1
  for (const [p, q] of checks) {
    if (p === 0) {
      if (q <= 0) return false
      continue
    }
    const r = q / p
    if (p < 0) {
      if (r >= t1) return false
      if (r > t0) t0 = r
    } else {
      if (r <= t0) return false
      if (r < t1) t1 = r
    }
  }
  return t0 < t1
}

function quadAt(a: number, b: number, c: number, t: number): number {
  const mt = 1 - t
  return mt * mt * a + 2 * mt * t * b + t * t * c
}

function pushQuadraticRoots(ts: number[], p0: number, c: number, p1: number, target: number): void {
  const a = p0 - 2 * c + p1
  const b = 2 * (c - p0)
  const d = p0 - target
  if (Math.abs(a) < 1e-12) {
    if (Math.abs(b) > 1e-12) {
      const t = -d / b
      if (t > 0 && t < 1) ts.push(t)
    }
    return
  }
  const disc = b * b - 4 * a * d
  if (disc < 0) return
  const root = Math.sqrt(disc)
  const t1 = (-b - root) / (2 * a)
  const t2 = (-b + root) / (2 * a)
  if (t1 > 0 && t1 < 1) ts.push(t1)
  if (t2 > 0 && t2 < 1 && t2 !== t1) ts.push(t2)
}

/** Whether a quadratic Bezier curve enters the open interior of a box (exact root-partition check). */
function quadBezierMeets(box: ContextLayoutNode, p0: { x: number; y: number }, c: { x: number; y: number }, p1: { x: number; y: number }): boolean {
  const minX = box.x
  const maxX = box.x + box.w
  const minY = box.y
  const maxY = box.y + box.h
  if (Math.max(p0.x, c.x, p1.x) <= minX || Math.min(p0.x, c.x, p1.x) >= maxX) return false
  if (Math.max(p0.y, c.y, p1.y) <= minY || Math.min(p0.y, c.y, p1.y) >= maxY) return false

  const strictlyIn = (x: number, y: number) => x > minX && x < maxX && y > minY && y < maxY
  if (strictlyIn(p0.x, p0.y) || strictlyIn(p1.x, p1.y)) return true
  if (strictlyIn(quadAt(p0.x, c.x, p1.x, 0.5), quadAt(p0.y, c.y, p1.y, 0.5))) return true

  const ts = [0, 1]
  pushQuadraticRoots(ts, p0.x, c.x, p1.x, minX)
  pushQuadraticRoots(ts, p0.x, c.x, p1.x, maxX)
  pushQuadraticRoots(ts, p0.y, c.y, p1.y, minY)
  pushQuadraticRoots(ts, p0.y, c.y, p1.y, maxY)
  ts.sort((first, second) => first - second)
  for (let i = 1; i < ts.length; i++) {
    if (ts[i]! <= ts[i - 1]!) continue
    const mid = (ts[i - 1]! + ts[i]!) / 2
    if (strictlyIn(quadAt(p0.x, c.x, p1.x, mid), quadAt(p0.y, c.y, p1.y, mid))) return true
  }
  return false
}

export function edgeMeetsAny(
  others: readonly ContextLayoutNode[],
  first: { x: number; y: number },
  last: { x: number; y: number },
  lane: number,
): boolean {
  const control = directControl(first, last, lane)
  return others.some((node) => segmentMeets(node, first, last) || (control !== undefined && quadBezierMeets(node, first, control, last)))
}
