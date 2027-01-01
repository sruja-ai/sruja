import type { ContextLayoutEdge } from './overviewLayout.ts'
import type { ContextRelation } from './systemOverview.ts'

/*
 * The drawing-side numbers of the context map that are not layout: which joins share a drawn line,
 * where a line's count sits on it, and how the zoom settles when the sheet or the topology moves.
 */

const ZOOM_MIN = 0.6
const ZOOM_MAX = 2.4
/** Below this width of sheet, the drawing arrives at its own size: its words stay readable and its
    lines reliable to tap, and Fit is there for the reader who wants the whole drawing at once. */
export const NARROW_SHEET = 600

/** One drawn line of the map: every join that runs the same way between the same two participants.
    The line is drawn from the first join, and its id is the drawn edge's id. */
export type JoinBundle = {
  id: string
  from: string
  to: string
  joins: ContextRelation[]
}

/** Bundles the joins that run the same way, so one direction draws one line with a count, while a
    join that runs back the other way keeps a line of its own. Reading order is kept. The key pairs
    the two ends as JSON, so ids of their own that carry arrows cannot fold two directions into one. */
export function bundlesOf(relations: readonly ContextRelation[]): JoinBundle[] {
  const grouped = new Map<string, ContextRelation[]>()
  for (const one of relations) {
    const key = JSON.stringify([one.from, one.to])
    const joins = grouped.get(key)
    if (joins) joins.push(one)
    else grouped.set(key, [one])
  }
  return [...grouped.values()].map((joins) => ({ id: joins[0]!.id, from: joins[0]!.from, to: joins[0]!.to, joins }))
}

/** The drawn line each join belongs to: its own when it leads a bundle, its bundle's otherwise. */
export function bundleIdOfJoin(bundles: readonly JoinBundle[]): Map<string, string> {
  return new Map(bundles.flatMap((bundle) => bundle.joins.map((one) => [one.id, bundle.id] as const)))
}

/** Where the count sits on a drawn line: on the line itself — the point its curve runs through at
    its middle, not the control point that steers it — or the middle of the middle stretch, which
    for a detour is the run along its channel. */
export function badgeAt({ points, control }: ContextLayoutEdge): { x: number; y: number } {
  if (control) {
    const first = points[0]!
    const last = points[1]!
    return { x: (first.x + 2 * control.x + last.x) / 4, y: (first.y + 2 * control.y + last.y) / 4 }
  }
  const at = Math.floor((points.length - 1) / 2)
  const first = points[at]!
  const last = points[at + 1]!
  return { x: (first.x + last.x) / 2, y: (first.y + last.y) / 2 }
}

/** The zoom one press of the zoom buttons leaves the sheet at. The floor is the zoom the sheet
    already has where that is below the manual one, so zooming out never enlarges a drawing that
    arrived fitted below the floor. */
export function stepZoom(at: number, by: number): number {
  return Math.min(ZOOM_MAX, Math.max(Math.min(at, ZOOM_MIN), Math.round((at + by) * 10) / 10))
}

/** The zoom a change settles at: a new topology takes the fit of the whole drawing, except on a
    narrow sheet, where it arrives at its own size; a moved room only tightens the zoom it already
    has, so a measurement that follows the fit itself cannot loop it back up. */
export function settleZoom(topologyChanged: boolean, zoom: number, fit: number, narrow: boolean): number {
  if (topologyChanged) return narrow ? 1 : fit
  return Math.min(zoom, fit)
}

/** Whether a room measurement only follows the drawing at the zoom it is shown at — the fit
    answering itself, which must not be read as the reader moving the room. */
export function ownEcho(widthMoved: boolean, roomHeight: number, drawnHeight: number): boolean {
  return !widthMoved && Math.abs(roomHeight - drawnHeight) <= 1
}

/** Measurements taken from the map sheet element to compute its usable room. */
export type SheetMeasurements = {
  width: number
  height: number
  borderX: number
  borderY: number
  padX: number
  padY: number
  maxHeight: number
  borderBox: boolean
}

/** The usable content room of the context sheet: its inner width (excluding border/padding, so a
    scrollbar never fakes a resize) and its CSS height ceiling when clamped (so zooming past
    max-height never triggers a resize snapback). */
export function sheetRoomOf(measured: SheetMeasurements): { width: number; height: number } {
  const width = Math.max(0, measured.width - measured.borderX - measured.padX)
  if (!(width > 0)) return { width: 0, height: 0 }
  const fallback = Math.max(0, measured.height - measured.borderY - measured.padY)
  const cap = Number.isFinite(measured.maxHeight) && measured.maxHeight > 0
    ? Math.max(0, measured.maxHeight - (measured.borderBox ? measured.borderY + measured.padY : 0))
    : fallback
  return { width: Math.floor(width), height: Math.floor(cap) }
}
