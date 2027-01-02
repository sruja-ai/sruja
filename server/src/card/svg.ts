import { wrapText } from '../../../src/model/text.ts'
import type { PublicDiagram } from '../../../src/io/publicDiagramFormat.ts'
import { CARD_COLOURS } from './colours.ts'
import { clipsSvg, drawingBounds, drawingLayers, drawingSvg, escapeXml, fitted, number } from './drawing.ts'
import type { Placing } from './drawing.ts'
import { CARD_MEASURE, drawableText } from './fonts.ts'
import { markSvg } from './mark.ts'

/*
 * A public copy as a whole SVG picture: the card of 1200 by 630 with the title, the author's name,
 * sruja.ai and the mark round its drawing; or the drawing alone for a page to show inline.
 */

export const CARD_SIZE = { width: 1200, height: 630 } as const

/** Where the drawing goes on the card, and the room it keeps inside that. */
const AREA = { x: 40, y: 150, width: 1120, height: 412, room: 12 } as const
const TITLE = { x: 136, width: 1008, size: 40, lineHeight: 50, firstBaseline: 84, most: 2 } as const
const FOOTER = { baseline: 604, size: 20, authorWidth: 700, authorX: 56, siteX: 1144 } as const
/** The most of an author's name that is read, in characters. */
const AUTHOR_MOST = 80
/** The room round the drawing when it stands alone. */
const ALONE_ROOM = 40
const FONT_FAMILY = 'Noto Sans, ui-sans-serif, system-ui, sans-serif'
let inlineClipCounter = 0

function resolveClipPrefix(explicit?: string): string {
  if (explicit !== undefined) {
    const safe = explicit.replace(/[^a-zA-Z0-9_-]/g, '')
    if (safe !== '') return `${safe}-`
  }
  inlineClipCounter += 1
  return `d${inlineClipCounter}-`
}

/** The drawing of `diagram`: the card with its frame, or alone at its own size when `frame` is false. Inline drawings keep Unicode scripts intact, render edge labels, expand to meaningful routed extents, and use scoped clip IDs so multiple drawings on one page cannot collide. */
export function publicDiagramSvg(diagram: PublicDiagram, options: { author: string; frame: boolean; clipPrefix?: string; filterText?: boolean; edgeLabels?: boolean }): string {
  const filterText = options.filterText ?? options.frame
  if (!options.frame) {
    const edgeLabels = options.edgeLabels ?? true
    const bounds = drawingBounds(diagram, true, { filterText, edgeLabels })
    const width = bounds.w + 2 * ALONE_ROOM
    const height = bounds.h + 2 * ALONE_ROOM
    const alone: Placing = { at: (x, y) => [x, y], by: (length) => length, scale: 1 }
    const clipPrefix = resolveClipPrefix(options.clipPrefix)
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${number(width)}" height="${number(height)}" viewBox="${number(bounds.x - ALONE_ROOM)} ${number(bounds.y - ALONE_ROOM)} ${number(width)} ${number(height)}"><g font-family="${FONT_FAMILY}">${clipsSvg(diagram, alone, clipPrefix)}${drawingSvg(diagram, alone, clipPrefix, { filterText, edgeLabels })}</g></svg>`
  }
  const bounds = drawingBounds(diagram, false)
  const scale = Math.min(1, (AREA.width - 2 * AREA.room) / bounds.w, (AREA.height - 2 * AREA.room) / bounds.h)
  const offsetX = AREA.x + AREA.room + ((AREA.width - 2 * AREA.room) - bounds.w * scale) / 2 - bounds.x * scale
  const offsetY = AREA.y + AREA.room + ((AREA.height - 2 * AREA.room) - bounds.h * scale) / 2 - bounds.y * scale
  const fitted: Placing = { at: (x, y) => [offsetX + x * scale, offsetY + y * scale], by: (length) => length * scale, scale }
  const areaRect = { x: AREA.x, y: AREA.y, w: AREA.width, h: AREA.height }
  const layers = drawingLayers(diagram, fitted, areaRect, '', { filterText, edgeLabels: options.edgeLabels ?? false })
  // Connection segments are clipped to the drawing area before emitting SVG so resvg never
  // allocates or rasterises huge off-screen dashed paths. Sibling clipped groups also avoid
  // resvg's nested-clip panic (geom.rs:27).
  const drawing = `<defs><clipPath id="drawing-area"><rect x="${AREA.x}" y="${AREA.y}" width="${AREA.width}" height="${AREA.height}"/></clipPath></defs>` +
    clipsSvg(diagram, fitted) +
    `<g clip-path="url(#drawing-area)">${layers.bands}</g>` +
    `<g clip-path="url(#drawing-area)">${layers.connections}</g>` +
    `<g clip-path="url(#drawing-area)">${layers.shapes}</g>`
  return frameSvg(diagram.title, options.author, drawing)
}

/** The card with its frame and no drawing, for a page whose diagram could not be drawn. */
export function stockCardSvg(title: string, author: string, options?: { filterText?: boolean }): string {
  return frameSvg(title, author, '', options?.filterText ?? true)
}

function frameSvg(title: string, author: string, body: string, filterText = true): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD_SIZE.width}" height="${CARD_SIZE.height}" viewBox="0 0 ${CARD_SIZE.width} ${CARD_SIZE.height}"><g font-family="${FONT_FAMILY}">` +
    `<rect width="${CARD_SIZE.width}" height="${CARD_SIZE.height}" fill="${CARD_COLOURS.canvas}"/>${markSvg(56, 44, 56)}${titleSvg(title, filterText)}${body}${footerSvg(author, filterText)}</g></svg>`
}

function titleSvg(title: string, filterText = true): string {
  const source = filterText ? drawableText(title) : title.replace(/\p{Cc}/gu, '').replace(/\u00a0/g, ' ')
  const lines = wrapText(source, TITLE.size, TITLE.width, TITLE.most, CARD_MEASURE)
  if (lines.length === 0) return ''
  return `<text class="card-title" x="${TITLE.x}" y="${TITLE.firstBaseline}" font-size="${TITLE.size}" fill="${CARD_COLOURS.ink}">` +
    lines.map((line, at) => `<tspan x="${TITLE.x}" dy="${at === 0 ? 0 : TITLE.lineHeight}">${escapeXml(line)}</tspan>`).join('') +
    '</text>'
}

function footerSvg(author: string, filterText = true): string {
  const source = filterText ? drawableText(author) : author.replace(/\p{Cc}/gu, '').replace(/\u00a0/g, ' ')
  const words = [...source].slice(0, AUTHOR_MOST).join('')
  const shown = fitted(words, FOOTER.size, FOOTER.authorWidth)
  const name = shown === '' ? '' : `<text class="card-author" x="${FOOTER.authorX}" y="${FOOTER.baseline}" font-size="${FOOTER.size}" fill="${CARD_COLOURS.author}">${escapeXml(shown)}</text>`
  return `${name}<text class="card-site" x="${FOOTER.siteX}" y="${FOOTER.baseline}" text-anchor="end" font-size="${FOOTER.size}" fill="${CARD_COLOURS.quiet}">sruja.ai</text>`
}
