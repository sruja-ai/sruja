import { BAND_NAME, bandLabels } from '../../../src/canvas/bandLabels.ts'
import type { PublicDiagram, PublicEdge, PublicNode } from '../../../src/io/publicDiagramFormat.ts'
import { callOf, wordsOf } from '../../../src/model/connections.ts'
import { boundsOf, groupKind, rectOf } from '../../../src/model/groups.ts'
import type { Rect } from '../../../src/model/groups.ts'
import { bandsOf } from '../../../src/model/layers.ts'
import { cutWithEllipsis, wrapText } from '../../../src/model/text.ts'
import type { Model, ModelNode } from '../../../src/model/types.ts'
import { isKindOf } from '../../../src/packs/resolve.ts'
import type { PackManifest } from '../../../src/packs/types.ts'
import { blockColour, CARD_COLOURS, GROUP_COLOURS } from './colours.ts'
import { CARD_MEASURE, drawableText, inlineText } from './fonts.ts'
import { cardPacks } from './packs.ts'

/*
 * A public copy drawn as SVG: bands, connections, groups and blocks, and nothing else of it. Every
 * place comes through a Placing, so the same drawing fills a card or stands alone on a page.
 */

/** How a point and a length of the diagram land in the picture. */
export type Placing = { at: (x: number, y: number) => [number, number]; by: (length: number) => number; scale: number }

/** The room a band leaves round its blocks, as src/model/layers.ts gives it. */
const ROOM = 28
const NAME = { size: 13, smallest: 9, line: 1.3, pad: 6, leastPad: 2 }
const GROUP_NAME = { size: 12, smallest: 9, pad: 12 }
const ARROW = { length: 8, halfWidth: 3 }
const DASHED_GROUPS = new Set(['network', 'generic'])

const clamp = (value: number, least: number, most: number) => Math.min(most, Math.max(least, value))

/** `text` as it is when no wider than `width`, else cut with an ellipsis. */
export function fitted(text: string, size: number, width: number): string {
  if (text === '' || CARD_MEASURE(text, size) <= width) return text
  return cutWithEllipsis(text, size, width, CARD_MEASURE)
}

/** A number as SVG writes it: at most two decimals and no trailing zeros. */
export const number = (value: number): string => String(Number(value.toFixed(2)))

/** Text as an element's content, with every mark of markup written as itself. */
export const escapeXml = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')

/** A public copy as the model's helpers read a diagram: its blocks with their places, and its layers. They ask for nothing else. */
export function modelOf(diagram: PublicDiagram): Model {
  // The place is kept apart, in the model's own `layout` map.
  const nodes: ModelNode[] = diagram.nodes.map(({ layout: _place, ...node }) => node)
  return {
    version: 1,
    nodes,
    edges: [],
    layout: Object.fromEntries(diagram.nodes.map((node) => [node.id, node.layout])),
    dismissed: [],
    packs: diagram.packs,
    ...(diagram.layers === undefined ? {} : { layers: diagram.layers }),
  }
}

export type DrawingOptions = {
  /** Apply the Noto Sans PNG glyph filter. True for card rasterisation; false for inline HTML/SVG so Unicode scripts remain intact. */
  filterText?: boolean
  /** Render edge labels along connection paths (used for inline detail view). */
  edgeLabels?: boolean
}

const textFilterOf = (options?: DrawingOptions) => (options?.filterText === false ? inlineText : drawableText)

/** Where the copy's blocks are, with the room a band leaves round them. When `includeRoutes` is true (inline detail view), meaningful nearby waypoints expand the viewBox without letting extreme outliers explode its size. */
export function drawingBounds(diagram: PublicDiagram, includeRoutes = false): Rect {
  const model = modelOf(diagram)
  const all = boundsOf(model.nodes.map((node) => rectOf(model, node.id)))!
  let minX = all.x
  let minY = all.y
  let maxX = all.x + all.w
  let maxY = all.y + all.h
  if (includeRoutes) {
    const margin = Math.min(2000, Math.max(400, Math.max(all.w, all.h) * 0.5))
    for (const edge of diagram.edges) {
      for (const point of edge.routing?.waypoints ?? []) {
        if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue
        if (point.x < all.x - margin || point.x > all.x + all.w + margin) continue
        if (point.y < all.y - margin || point.y > all.y + all.h + margin) continue
        minX = Math.min(minX, point.x)
        minY = Math.min(minY, point.y)
        maxX = Math.max(maxX, point.x)
        maxY = Math.max(maxY, point.y)
      }
    }
  }
  return { x: minX - ROOM, y: minY - ROOM, w: maxX - minX + 2 * ROOM, h: maxY - minY + 2 * ROOM }
}

/** The packs a copy lists, which alone say what its blocks are. */
const packsOf = (diagram: PublicDiagram): PackManifest[] => cardPacks.filter((pack) => diagram.packs.some((ref) => ref.id === pack.id))

export function drawingLayers(diagram: PublicDiagram, placing: Placing, clip?: Rect, clipPrefix = '', options?: DrawingOptions): { bands: string; connections: string; shapes: string } {
  const model = modelOf(diagram)
  const packs = packsOf(diagram)
  const filter = textFilterOf(options)
  const showEdgeLabels = options?.edgeLabels === true
  return {
    bands: bandsSvg(diagram, model, placing, filter).join(''),
    connections: diagram.edges.map((edge) => connectionSvg(edge, model, placing, clip, filter, showEdgeLabels)).join(''),
    shapes: [
      ...diagram.nodes.filter((node) => isKindOf(packs, node.type, 'group')).map((node) => groupSvg(node, model, placing, filter)),
      ...diagram.nodes.filter((node) => !isKindOf(packs, node.type, 'group')).map((node) => blockSvg(node, model, packs, placing, clipPrefix, filter)),
    ].join(''),
  }
}

export function drawingSvg(diagram: PublicDiagram, placing: Placing, clipPrefix = '', options?: DrawingOptions): string {
  const { bands, connections, shapes } = drawingLayers(diagram, placing, undefined, clipPrefix, options)
  return bands + connections + shapes
}

/* Bands */

function bandsSvg(diagram: PublicDiagram, model: Model, placing: Placing, filter: (text: string) => string): string[] {
  if (diagram.layers === undefined) return []
  const bands = bandsOf(model)
  const labels = bandLabels(bands, model.nodes.map((node) => rectOf(model, node.id)))
  const size = clamp(GROUP_NAME.size * placing.scale, GROUP_NAME.smallest, GROUP_NAME.size)
  return bands.flatMap((band, at) => {
    const label = labels[at]!
    const [x, y] = placing.at(band.x, band.y)
    const [tx, ty] = placing.at(label.atEnd ? label.x + label.w : label.x, label.y + BAND_NAME.ascent)
    const name = filter(band.layer.name).toUpperCase()
    return [
      `<rect class="layer-band" x="${number(x)}" y="${number(y)}" width="${number(placing.by(band.w))}" height="${number(placing.by(band.h))}" rx="16" fill="${CARD_COLOURS.ink}" fill-opacity="0.035" stroke="${CARD_COLOURS.ink}" stroke-opacity="0.17" stroke-width="1" stroke-dasharray="6 5"/>`,
      ...(name === '' ? [] : [`<text class="layer-name" x="${number(tx)}" y="${number(ty)}"${label.atEnd ? ' text-anchor="end"' : ''} font-size="${number(size)}" letter-spacing="0.05em" fill="${CARD_COLOURS.quiet}">${escapeXml(name)}</text>`]),
    ]
  })
}

/* Connections */

type Point = [number, number]

const centreOf = ({ x, y, w, h }: Rect): Point => [x + w / 2, y + h / 2]

/** Where a connection leaves or enters a box on a given side, at a share of the way along it. */
function anchorPoint(box: Rect, anchor: { side: 'top' | 'right' | 'bottom' | 'left'; offset?: number }): Point {
  const share = anchor.offset ?? 0.5
  if (anchor.side === 'top') return [box.x + share * box.w, box.y]
  if (anchor.side === 'bottom') return [box.x + share * box.w, box.y + box.h]
  if (anchor.side === 'left') return [box.x, box.y + share * box.h]
  return [box.x + box.w, box.y + share * box.h]
}

/** Where the line from a box's centre toward a point crosses the box's border. */
function borderPoint(box: Rect, toward: Point): Point {
  const centre = centreOf(box)
  const dx = toward[0] - centre[0]
  const dy = toward[1] - centre[1]
  const reach = Math.min(dx === 0 ? Infinity : box.w / 2 / Math.abs(dx), dy === 0 ? Infinity : box.h / 2 / Math.abs(dy))
  return Number.isFinite(reach) ? [centre[0] + dx * reach, centre[1] + dy * reach] : centre
}

const DASH_PATTERN = '5 5'
const DASH_PERIOD = 10

/** Clips segment `a`→`b` to `box` using Liang-Barsky. Returns the clipped points and start parameter `t0` in [0, 1], or null if outside. */
function clipSegment(a: Point, b: Point, box: Rect): { start: Point; end: Point; t0: number } | null {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  let t0 = 0
  let t1 = 1
  const checks: [number, number][] = [
    [-dx, a[0] - box.x],
    [dx, box.x + box.w - a[0]],
    [-dy, a[1] - box.y],
    [dy, box.y + box.h - a[1]],
  ]
  for (const [p, q] of checks) {
    if (p === 0) {
      if (q < 0) return null
    } else {
      const r = q / p
      if (p < 0) {
        if (r > t1) return null
        if (r > t0) t0 = r
      } else {
        if (r < t0) return null
        if (r < t1) t1 = r
      }
    }
  }
  return { start: [a[0] + t0 * dx, a[1] + t0 * dy], end: [a[0] + t1 * dx, a[1] + t1 * dy], t0 }
}

const samePoint = (one: Point, other: Point) => Math.abs(one[0] - other[0]) < 1e-6 && Math.abs(one[1] - other[1]) < 1e-6

/** Splits card-space `points` into sub-polylines clipped to `clip`, tracking dash offset in card pixels so visible dashes stay aligned. */
function clippedPolylines(points: readonly Point[], clip: Rect): { points: Point[]; offset: number }[] {
  // Small margin keeps stroke caps flush with the SVG clipPath edge without exposing giant segments to resvg.
  const padded: Rect = { x: clip.x - 2, y: clip.y - 2, w: clip.w + 4, h: clip.h + 4 }
  const out: { points: Point[]; offset: number }[] = []
  let distance = 0
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]!
    const b = points[i + 1]!
    const segLen = Math.hypot(b[0] - a[0], b[1] - a[1])
    const hit = clipSegment(a, b, padded)
    if (hit !== null && segLen > 0) {
      const previous = out.at(-1)
      if (previous !== undefined && samePoint(previous.points.at(-1)!, hit.start)) {
        previous.points.push(hit.end)
      } else {
        out.push({ points: [hit.start, hit.end], offset: (distance + hit.t0 * segLen) % DASH_PERIOD })
      }
    }
    distance += segLen
  }
  return out
}

function pointAlongPolyline(points: readonly Point[], share: number): Point {
  const t = clamp(share, 0.1, 0.9)
  let total = 0
  const lengths: number[] = []
  for (let i = 0; i < points.length - 1; i++) {
    const d = Math.hypot(points[i + 1]![0] - points[i]![0], points[i + 1]![1] - points[i]![1])
    lengths.push(d)
    total += d
  }
  if (total === 0) return points[0] ?? [0, 0]
  let target = total * t
  for (let i = 0; i < lengths.length; i++) {
    const len = lengths[i]!
    if (target <= len || i === lengths.length - 1) {
      const a = points[i]!
      const b = points[i + 1]!
      const local = len > 0 ? clamp(target / len, 0, 1) : 0
      return [a[0] + (b[0] - a[0]) * local, a[1] + (b[1] - a[1]) * local]
    }
    target -= len
  }
  return points.at(-1)!
}

function edgeLabelSvg(edge: PublicEdge, points: readonly Point[], filter: (text: string) => string): string {
  const raw = filter(wordsOf(edge)).trim()
  if (raw === '') return ''
  const size = 11
  const padX = 5
  const padY = 2
  const boxH = size + padY * 2 + 2
  const textW = Math.ceil(CARD_MEASURE(raw, size))
  const boxW = textW + padX * 2
  const [px, py] = pointAlongPolyline(points, edge.routing?.labelAt ?? 0.5)
  const rectX = px - boxW / 2
  const rectY = py - boxH / 2
  return (
    `<rect class="edge-label-bg" x="${number(rectX)}" y="${number(rectY)}" width="${number(boxW)}" height="${number(boxH)}" rx="4" fill="${CARD_COLOURS.panel}" fill-opacity="0.94"/>` +
    `<text class="edge-label" x="${number(px)}" y="${number(py + size * 0.36)}" text-anchor="middle" font-size="${size}" fill="${CARD_COLOURS.author}">${escapeXml(raw)}</text>`
  )
}

function connectionSvg(edge: PublicEdge, model: Model, placing: Placing, clip?: Rect, filter: (text: string) => string = drawableText, showEdgeLabels = false): string {
  const from = rectOf(model, edge.from)
  const to = rectOf(model, edge.to)
  const waypoints = (edge.routing?.waypoints ?? []).map((point) => [point.x, point.y] as Point)
  const start = edge.routing?.from ? anchorPoint(from, edge.routing.from) : borderPoint(from, waypoints[0] ?? centreOf(to))
  const end = edge.routing?.to ? anchorPoint(to, edge.routing.to) : borderPoint(to, waypoints.at(-1) ?? centreOf(from))
  const line: Point[] = [start, ...waypoints, end]
  const rawLine: Point[] = showEdgeLabels ? line.map((point) => placing.at(point[0], point[1])) : []

  // The line stops at the base of its arrowhead, whose tip is the last point. The head is sized for the picture, so it is as long however small the drawing.
  let head = ''
  const before = line.at(-2)!
  const length = Math.hypot(end[0] - before[0], end[1] - before[1])
  const reach = ARROW.length / placing.scale
  if (length >= reach) {
    const unit: Point = [(end[0] - before[0]) / length, (end[1] - before[1]) / length]
    const base: Point = [end[0] - unit[0] * reach, end[1] - unit[1] * reach]
    line[line.length - 1] = base
    const tip = placing.at(end[0], end[1])
    const tipVisible = clip === undefined || (tip[0] >= clip.x - ARROW.length && tip[0] <= clip.x + clip.w + ARROW.length && tip[1] >= clip.y - ARROW.length && tip[1] <= clip.y + clip.h + ARROW.length)
    if (tipVisible) {
      const wing: Point = [(-unit[1] * ARROW.halfWidth) / placing.scale, (unit[0] * ARROW.halfWidth) / placing.scale]
      const triangle: Point[] = [end, [base[0] + wing[0], base[1] + wing[1]], [base[0] - wing[0], base[1] - wing[1]]]
      head = `<polygon class="arrowhead" points="${triangle.map((point) => placing.at(point[0], point[1]).map(number).join(',')).join(' ')}" fill="${CARD_COLOURS.linkArrow}"/>`
    }
  }
  const asyncEdge = callOf(edge) === 'async'
  const dash = asyncEdge ? ` stroke-dasharray="${DASH_PATTERN}"` : ''
  const cardPoints = line.map((point) => placing.at(point[0], point[1]))
  const pieces = clip === undefined ? [{ points: cardPoints, offset: 0 }] : clippedPolylines(cardPoints, clip)
  const lines = pieces.map((piece) => {
    const dashOffset = asyncEdge && piece.offset > 0.01 ? ` stroke-dashoffset="${number(piece.offset)}"` : ''
    return `<polyline class="connection" points="${piece.points.map((point) => point.map(number).join(',')).join(' ')}" fill="none" stroke="${CARD_COLOURS.link}" stroke-width="1.5"${dash}${dashOffset}/>`
  }).join('')
  const label = showEdgeLabels ? edgeLabelSvg(edge, rawLine, filter) : ''
  return `${lines}${head}${label}`
}

/* Groups */

function groupSvg(node: PublicNode, model: Model, placing: Placing, filter: (text: string) => string): string {
  const box = rectOf(model, node.id)
  const kind = groupKind(node)
  const [x, y] = placing.at(box.x, box.y)
  const w = placing.by(box.w)
  const h = placing.by(box.h)
  const size = clamp(GROUP_NAME.size * placing.scale, GROUP_NAME.smallest, GROUP_NAME.size)
  const pad = clamp(GROUP_NAME.pad * placing.scale, 3, GROUP_NAME.pad)
  const rawName = filter(node.name)
  const name = fitted(rawName, size, w - 2 * pad)
  const dash = kind === 'zone' ? ' stroke-dasharray="2 4"' : DASHED_GROUPS.has(kind) ? ' stroke-dasharray="6 4"' : ''
  // Use dark ink token for group labels so contrast passes WCAG AA on light/tinted backgrounds.
  return `<rect class="group" x="${number(x)}" y="${number(y)}" width="${number(w)}" height="${number(h)}" rx="16" fill="${GROUP_COLOURS[kind]}" fill-opacity="0.06" stroke="${GROUP_COLOURS[kind]}" stroke-opacity="0.7" stroke-width="1.5"${dash}/>` +
    (rawName === '' ? '' : `<text class="group-name" x="${number(x + pad)}" y="${number(y + pad + size)}" font-size="${number(size)}" fill="${CARD_COLOURS.ink}">${escapeXml(name)}</text>`)
}

/* Blocks */

function blockSvg(node: PublicNode, model: Model, packs: readonly PackManifest[], placing: Placing, clipPrefix = '', filter: (text: string) => string = drawableText): string {
  const box = rectOf(model, node.id)
  const [x, y] = placing.at(box.x, box.y)
  const w = placing.by(box.w)
  const h = placing.by(box.h)
  const colour = blockColour(packs, node.type)
  const corner = number(placing.by(10))
  const shape = `x="${number(x)}" y="${number(y)}" width="${number(w)}" height="${number(h)}" rx="${corner}"`
  return `<rect class="block" ${shape} fill="${CARD_COLOURS.panel}"/>` +
    `<rect ${shape} fill="${colour}" fill-opacity="0.13" stroke="${colour}" stroke-opacity="0.6" stroke-width="1"/>` +
    blockName(node, x, y, w, h, placing.scale, clipPrefix, filter)
}

/** A block's name over as many lines as fit it, the last cut with an ellipsis; nothing when the box has no room for a line. The room inside shrinks with the drawing, so a small block still holds a line. The words are clipped to the box, so they never draw over another. */
function blockName(node: PublicNode, x: number, y: number, w: number, h: number, scale: number, clipPrefix = '', filter: (text: string) => string = drawableText): string {
  const size = clamp(NAME.size * scale, NAME.smallest, NAME.size)
  const pad = clamp(NAME.pad * scale, NAME.leastPad, NAME.pad)
  const lineHeight = NAME.line * size
  const innerW = w - 2 * pad
  const innerH = h - 2 * pad
  const most = Math.floor(innerH / lineHeight)
  if (most < 1 || innerW < CARD_MEASURE('…', size)) return ''
  const lines = nameLines(filter(node.name), size, innerW, most)
  if (lines.length === 0) return ''
  const middle = number(x + w / 2)
  const top = y + pad + (innerH - lines.length * lineHeight) / 2
  const clipId = `clip-${clipPrefix}${node.id}`
  return `<text class="block-name" x="${middle}" y="${number(top + lineHeight * 0.78)}" text-anchor="middle" font-size="${number(size)}" fill="${CARD_COLOURS.ink}" clip-path="url(#${clipId})">` +
    lines.map((line, at) => `<tspan x="${middle}" dy="${at === 0 ? 0 : number(lineHeight)}">${escapeXml(line)}</tspan>`).join('') +
    '</text>'
}

/** The lines a block's name takes: the editor's own wrapping, and where words are left out, the last line ends after a whole word with an ellipsis, not in the middle of one. */
function nameLines(text: string, size: number, width: number, most: number): string[] {
  const all = wrapText(text, size, width, Number.POSITIVE_INFINITY, CARD_MEASURE)
  if (all.length <= most) return all
  return [...all.slice(0, most - 1), atWordEnd(all[most - 1]!, size, width)]
}

/** A line that fits on its own, kept to the whole words that leave room for an ellipsis after them. A single word with no such room is cut where it stops fitting. */
function atWordEnd(line: string, size: number, width: number): string {
  const words = line.split(' ')
  let kept = words[0]!
  for (const word of words.slice(1)) {
    if (CARD_MEASURE(`${kept} ${word}…`, size) > width) break
    kept += ` ${word}`
  }
  return CARD_MEASURE(`${kept}…`, size) <= width ? `${kept}…` : cutWithEllipsis(kept, size, width, CARD_MEASURE)
}

/** The clips that keep each block's words inside its box. */
export function clipsSvg(diagram: PublicDiagram, placing: Placing, clipPrefix = ''): string {
  const model = modelOf(diagram)
  const packs = packsOf(diagram)
  return '<defs>' + diagram.nodes.filter((node) => !isKindOf(packs, node.type, 'group')).map((node) => {
    const box = rectOf(model, node.id)
    const [x, y] = placing.at(box.x + 1, box.y + 1)
    return `<clipPath id="clip-${clipPrefix}${node.id}"><rect x="${number(x)}" y="${number(y)}" width="${number(Math.max(0, placing.by(box.w) - 2))}" height="${number(Math.max(0, placing.by(box.h) - 2))}"/></clipPath>`
  }).join('') + '</defs>'
}
