import type { PublicDiagram, PublicEdge } from '../../../src/io/publicDiagramFormat.ts'
import { wordsOf } from '../../../src/model/connections.ts'
import type { Rect } from '../../../src/model/groups.ts'
import { rectOf } from '../../../src/model/groups.ts'
import { wrapText } from '../../../src/model/text.ts'
import type { Model } from '../../../src/model/types.ts'
import { CARD_COLOURS } from './colours.ts'
import { CARD_MEASURE } from './fonts.ts'

/*
 * Edge-label placement for inline SVG drawings (`frame: false`). Wraps long
 * labels to a readable width, offsets labels perpendicular to tight connectors
 * so arrowheads remain unobstructed, nudges overlapping labels apart, exposes
 * bounding rects so the viewBox never clips them, and emits SVG meant to paint
 * in the top layer above blocks.
 */

export type LabelPoint = [number, number]

export type PlacedEdgeLabel = {
  lines: string[]
  cx: number
  cy: number
  rect: Rect
  fontSize: number
  lineHeight: number
}

const FONT_SIZE = 11
const LINE_HEIGHT = 14
const PAD_X = 6
const PAD_Y = 3
const MAX_WIDTH = 240
const MAX_LINES = 4
const ARROW_CLEARANCE = 14
const OFFSET_GAP = 6
const MAX_NUDGE_ATTEMPTS = 8

const clamp = (value: number, least: number, most: number) => Math.min(most, Math.max(least, value))

const escapeXml = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')

const centreOf = ({ x, y, w, h }: Rect): LabelPoint => [x + w / 2, y + h / 2]

function anchorPoint(box: Rect, anchor: { side: 'top' | 'right' | 'bottom' | 'left'; offset?: number }): LabelPoint {
  const share = anchor.offset ?? 0.5
  if (anchor.side === 'top') return [box.x + share * box.w, box.y]
  if (anchor.side === 'bottom') return [box.x + share * box.w, box.y + box.h]
  if (anchor.side === 'left') return [box.x, box.y + share * box.h]
  return [box.x + box.w, box.y + share * box.h]
}

function borderPoint(box: Rect, toward: LabelPoint): LabelPoint {
  const centre = centreOf(box)
  const dx = toward[0] - centre[0]
  const dy = toward[1] - centre[1]
  const reach = Math.min(dx === 0 ? Infinity : box.w / 2 / Math.abs(dx), dy === 0 ? Infinity : box.h / 2 / Math.abs(dy))
  return Number.isFinite(reach) ? [centre[0] + dx * reach, centre[1] + dy * reach] : centre
}

export function edgePolyline(edge: PublicEdge, model: Model): LabelPoint[] {
  const from = rectOf(model, edge.from)
  const to = rectOf(model, edge.to)
  const waypoints = (edge.routing?.waypoints ?? []).map((point) => [point.x, point.y] as LabelPoint)
  const start = edge.routing?.from ? anchorPoint(from, edge.routing.from) : borderPoint(from, waypoints[0] ?? centreOf(to))
  const end = edge.routing?.to ? anchorPoint(to, edge.routing.to) : borderPoint(to, waypoints.at(-1) ?? centreOf(from))
  return [start, ...waypoints, end]
}

function polylinePointAndTangent(points: readonly LabelPoint[], share: number): { point: LabelPoint; dx: number; dy: number; length: number } {
  const t = clamp(share, 0.15, 0.85)
  let total = 0
  const lengths: number[] = []
  for (let i = 0; i < points.length - 1; i++) {
    const d = Math.hypot(points[i + 1]![0] - points[i]![0], points[i + 1]![1] - points[i]![1])
    lengths.push(d)
    total += d
  }
  if (total === 0) return { point: points[0] ?? [0, 0], dx: 1, dy: 0, length: 0 }
  let target = total * t
  for (let i = 0; i < lengths.length; i++) {
    const len = lengths[i]!
    if (target <= len || i === lengths.length - 1) {
      const a = points[i]!
      const b = points[i + 1]!
      const local = len > 0 ? clamp(target / len, 0, 1) : 0
      const ux = len > 0 ? (b[0] - a[0]) / len : 1
      const uy = len > 0 ? (b[1] - a[1]) / len : 0
      return { point: [a[0] + (b[0] - a[0]) * local, a[1] + (b[1] - a[1]) * local], dx: ux, dy: uy, length: total }
    }
    target -= len
  }
  const last = points.at(-1)!
  return { point: last, dx: 1, dy: 0, length: total }
}

function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w + 2 && a.x + a.w + 2 > b.x && a.y < b.y + b.h + 2 && a.y + a.h + 2 > b.y
}

const fmt = (value: number): string => String(Number(value.toFixed(2)))

/** Lays out every edge label in diagram coordinates, wrapping long labels and keeping short connectors and arrowheads clear. */
export function layoutEdgeLabels(
  diagram: PublicDiagram,
  model: Model,
  filter: (text: string) => string,
  scale = 1,
): PlacedEdgeLabel[] {
  const placed: PlacedEdgeLabel[] = []
  for (const edge of diagram.edges) {
    const raw = filter(wordsOf(edge)).trim()
    if (raw === '') continue
    const line = edgePolyline(edge, model)
    const { point, dx, dy, length } = polylinePointAndTangent(line, edge.routing?.labelAt ?? 0.5)
    const lines = wrapText(raw, FONT_SIZE, MAX_WIDTH, MAX_LINES, CARD_MEASURE)
    if (lines.length === 0) continue

    const textW = Math.max(...lines.map((part) => CARD_MEASURE(part, FONT_SIZE)))
    const boxW = Math.ceil(textW) + PAD_X * 2
    const boxH = lines.length * LINE_HEIGHT + PAD_Y * 2

    const isHorizontal = Math.abs(dx) >= Math.abs(dy)
    // On tight spans where the pill would crowd the line or arrowhead, offset clear of the connector.
    const freeAlongAxis = length - ARROW_CLEARANCE
    const needsOffset = isHorizontal ? boxW > freeAlongAxis : boxH > freeAlongAxis

    let cx = point[0] * scale
    let cy = point[1] * scale
    if (needsOffset) {
      if (isHorizontal) cy -= boxH / 2 + OFFSET_GAP
      else cx += boxW / 2 + OFFSET_GAP
    }

    let rect: Rect = { x: cx - boxW / 2, y: cy - boxH / 2, w: boxW, h: boxH }
    for (let attempt = 1; attempt <= MAX_NUDGE_ATTEMPTS; attempt++) {
      if (!placed.some((other) => rectsOverlap(rect, other.rect))) break
      const step = needsOffset && isHorizontal ? attempt * (boxH + 4) : Math.ceil(attempt / 2) * (boxH + 4)
      const sign = needsOffset && isHorizontal ? -1 : attempt % 2 === 1 ? -1 : 1
      const nextCy = cy + sign * step
      rect = { x: cx - boxW / 2, y: nextCy - boxH / 2, w: boxW, h: boxH }
      if (attempt === MAX_NUDGE_ATTEMPTS || !placed.some((other) => rectsOverlap(rect, other.rect))) {
        cy = nextCy
        break
      }
    }

    placed.push({ lines, cx, cy, rect, fontSize: FONT_SIZE, lineHeight: LINE_HEIGHT })
  }
  return placed
}

export function renderEdgeLabelsSvg(labels: readonly PlacedEdgeLabel[]): string {
  return labels
    .map((label) => {
      const { rect, lines, cx, cy, fontSize, lineHeight } = label
      const firstBaseline = cy - ((lines.length - 1) * lineHeight) / 2 + fontSize * 0.35
      const spans = lines
        .map((line, index) => `<tspan x="${fmt(cx)}" dy="${index === 0 ? 0 : fmt(lineHeight)}">${escapeXml(line)}</tspan>`)
        .join('')
      return (
        `<rect class="edge-label-bg" x="${fmt(rect.x)}" y="${fmt(rect.y)}" width="${fmt(rect.w)}" height="${fmt(rect.h)}" rx="4" fill="${CARD_COLOURS.panel}" fill-opacity="0.96" stroke="${CARD_COLOURS.link}" stroke-opacity="0.3" stroke-width="0.75"/>` +
        `<text class="edge-label" x="${fmt(cx)}" y="${fmt(firstBaseline)}" text-anchor="middle" font-size="${fontSize}" fill="${CARD_COLOURS.author}">${spans}</text>`
      )
    })
    .join('')
}
