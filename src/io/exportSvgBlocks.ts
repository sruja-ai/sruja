import { OPENS_MARK, markupOf } from '../canvas/iconSet.ts'
import { outlineOf } from '../model/blockOutline.ts'
import type { BlockShape } from '../model/blockShapes.ts'
import type { ExportColours } from './exports.ts'

/** Returns a custom shape as an SVG group, with its top-left corner at x and y. */
export function shapedSvg(shape: BlockShape, x: number, y: number, w: number, h: number, colours: ExportColours, dash: string): string {
  const { path, detail } = outlineOf(shape, w, h)
  return `<g transform="${translated(x, y)}" stroke="${colours.line}"><path class="block" fill="${colours.panel}" d="${path}"${dash}/>${detail ? `<path d="${detail}" fill="none"/>` : ''}</g>`
}

/** Returns a small filled shape for the picture's key, with its top-left corner at x and y. It is scaled unevenly, so its lines are kept from scaling with it. */
export function shapeSwatchSvg(shape: BlockShape, x: number, y: number, colour: string): string {
  const { path, detail } = outlineOf(shape, 44, 28)
  const line = 'vector-effect="non-scaling-stroke"'
  return `<g transform="${translated(x, y)} scale(.41 .64)" stroke="${colour}"><path fill="${colour}" fill-opacity=".13" d="${path}" ${line}/>${detail ? `<path d="${detail}" fill="none" ${line}/>` : ''}</g>`
}

const translated = (x: number, y: number) => `translate(${svgNumber(x)} ${svgNumber(y)})`

/**
 * The mark that says a block or a group opens another diagram, as on the canvas: a small disc
 * with its centre on the corner. A ring in the canvas colour keeps it apart from what it sits on;
 * in a picture with nothing painted behind it, there is no ring.
 */
export function opensMark(x: number, y: number, colours: ExportColours, ring: string): string {
  const squares = markupOf(OPENS_MARK.icon, OPENS_MARK.size, OPENS_MARK.strokeWidth)?.replaceAll('currentColor', colours.accent)
  return `<g class="opens" transform="translate(${svgNumber(x)} ${svgNumber(y)})"><circle r="10" fill="${colours.accentSoft}" stroke="${ring}" stroke-width="2"/>${
    squares ? `<g transform="translate(${svgNumber(-OPENS_MARK.size / 2)} ${svgNumber(-OPENS_MARK.size / 2)})">${squares}</g>` : ''
  }</g>`
}

/** Returns text that is safe between SVG tags. An attribute needs its quotes escaped as well. */
export const escapeSvgText = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

/** A number for the picture: rounded, and without a trailing ".0". */
export const svgNumber = (value: number) => String(Math.round(value * 100) / 100)
