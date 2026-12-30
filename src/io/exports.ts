import { iconMarkup } from '../canvas/iconSet.ts'
import { LINK_WORDS, routesOf, WORDS, WORDS_MARGIN } from '../canvas/routing.ts'
import type { Route } from '../canvas/routing.ts'
import { drawnBounds } from './drawnBounds.ts'
import { blockHeight, blockLines, shapeBoxOf, wordsHeight } from '../model/blockText.ts'
import { callOf, wordsOf } from '../model/connections.ts'
import type { BlockLines } from '../model/blockText.ts'
import { GROUP_KIND_LABEL, GROUP_NAME_SIZE, groupKind, isGroup, kindOf, rectOf } from '../model/groups.ts'
import { NOTE_PADDING, NOTE_TEXT, isNote, noteHeight, noteLines } from '../model/notes.ts'
import { LINE_MEANING, legendLines, OPENS_MEANING, legendOf } from '../model/legend.ts'
import type { Legend } from '../model/legend.ts'
import type { GroupKind, Rect } from '../model/groups.ts'
import { blockSummary } from '../model/summary.ts'
import { textWidth, wrapText } from '../model/text.ts'
import type { Model, ModelEdge, ModelNode } from '../model/types.ts'
import { iconOf, isKindOf, paletteEntry } from '../packs/resolve.ts'
import type { PackManifest } from '../packs/types.ts'
import { escapeSvgText, opensMark, shapedSvg, shapeSwatchSvg, svgNumber } from './exportSvgBlocks.ts'

/*
 * The diagram as text: a Mermaid flowchart for wikis and chat tools, and an SVG picture for
 * anywhere an image goes. Both are plain functions of the model, so they are tested here and need
 * nothing from the screen. A PNG is made from the SVG in the browser, where a canvas can draw it.
 */

/** How the exported picture is coloured, and how many pixels a canvas unit takes up. */
/** `legend` asks for the key to the picture under the diagram. Left out, there is none: nothing of the diagram itself is lost without it. */
export type ExportOptions = { look: 'light' | 'dark' | 'transparent'; scale: number; legend?: boolean; statedOnly?: boolean }

/** The colours and the lettering of the picture, read from the theme it is drawn in. */
export type ExportColours = {
  canvas: string
  panel: string
  ink: string
  inkSoft: string
  /** The colour of the words on a connection. */
  linkWords: string
  line: string
  link: string
  /** The mark of a block that opens another diagram, and the tint behind it. */
  accent: string
  accentSoft: string
  font: string
  /** The colour of each kind of group, as on the canvas. */
  groups: Record<GroupKind, string>
}

/** How much of the background is left free around the outermost blocks. */
const MARGIN = 48

/** The size of a picture with nothing in it. */
const EMPTY = { w: 640, h: 400 }

/** Ids Mermaid reads as something else, so a block or a group cannot be named with one. */
const MERMAID_WORDS = new Set(['end', 'subgraph', 'graph', 'flowchart', 'direction', 'style', 'class', 'classDef', 'click', 'linkStyle', 'default'])

const UNSPECIFIED_LINK_STYLE = 'stroke-dasharray: 1 5'

/* ---------------------------------------------------------------------------------------------- */
/* Mermaid                                                                                         */
/* ---------------------------------------------------------------------------------------------- */

/** The diagram as a Mermaid flowchart. Layers are not part of Mermaid, and neither are notes, so both are left out. */
export function mermaidOf(model: Model, packs: readonly PackManifest[]): string {
  // A note has no id here, so a connection drawn to one in a file is left out too, as one to a block that is not in the diagram.
  const ids = mermaidIds(model.nodes.filter((node) => !isNote(node)))
  const lines = ['flowchart LR']
  const write = (node: ModelNode, depth: number) => {
    const indent = '  '.repeat(depth)
    const id = ids.get(node.id)
    if (id === undefined) return
    if (isGroup(node)) {
      lines.push(`${indent}subgraph ${id}["${mermaidText(node.name)}"]`)
      for (const child of childrenOf(model, node.id)) write(child, depth + 1)
      lines.push(`${indent}end`)
      return
    }
    const [open, close] = mermaidShape(packs, node.type)
    lines.push(`${indent}${id}${open}"${mermaidText(node.name)}"${close}`)
  }
  for (const node of childrenOf(model)) write(node, 1)
  // Mermaid indexes only the arrows we emit. Edges to notes or missing blocks take no index.
  const written = model.edges.filter((edge) => ids.has(edge.from) && ids.has(edge.to))
  const unspecified: number[] = []
  for (const [index, edge] of written.entries()) {
    const call = callOf(edge)
    const arrow = call === 'async' ? '-.->' : '-->'
    const edgeWords = wordsOf(edge)
    const label = edgeWords ? `|"${mermaidText(edgeWords)}"|` : ''
    lines.push(`  ${ids.get(edge.from)} ${arrow}${label} ${ids.get(edge.to)}`)
    if (call === 'unspecified') unspecified.push(index)
  }
  // Keep the dotted style independent of any custom label.
  if (unspecified.length > 0) lines.push(`  linkStyle ${unspecified.join(',')} ${UNSPECIFIED_LINK_STYLE}`)
  return `${lines.join('\n')}\n`
}

/**
 * The name each block goes by in Mermaid. Its own id when Mermaid can read it, and otherwise its
 * place in the list, which is the same wherever it is used.
 */
function mermaidIds(nodes: readonly ModelNode[]): Map<string, string> {
  return new Map(
    nodes.map((node, index) => [
      node.id,
      /^[A-Za-z_][A-Za-z0-9_-]*$/.test(node.id) && !MERMAID_WORDS.has(node.id) ? node.id : `n${index}`,
    ]),
  )
}

/** The brackets that draw a block as what it is: a store, a queue, a system of someone else's, or a plain box. */
function mermaidShape(packs: readonly PackManifest[], type: string): [open: string, close: string] {
  if (isKindOf(packs, type, 'database')) return ['[(', ')]']
  if (isKindOf(packs, type, 'queue')) return ['[[', ']]']
  if (isKindOf(packs, type, 'externalSystem')) return ['([', '])']
  return ['[', ']']
}

/** Text for Mermaid, with the characters it would read as its own written another way. */
function mermaidText(text: string): string {
  return text
    .replaceAll('&', '#amp;')
    .replaceAll('"', '#quot;')
    .replaceAll('|', '#124;')
    .replaceAll('<', '#lt;')
    .replaceAll('>', '#gt;')
    .replace(/\s+/g, ' ')
}

/* ---------------------------------------------------------------------------------------------- */
/* SVG                                                                                             */
/* ---------------------------------------------------------------------------------------------- */

/** The diagram as an SVG picture, drawn the way the canvas shows it. */
export function svgOf(model: Model, packs: readonly PackManifest[], options: ExportOptions, colours: ExportColours, insides?: ReadonlySet<string>): string {
  return svgPicture(model, packs, options, colours, insides).svg
}

/** The project reader places controls over the image in the same coordinates as its viewBox. */
export function svgPicture(model: Model, packs: readonly PackManifest[], options: ExportOptions, colours: ExportColours, insides?: ReadonlySet<string>) {
  // Where the marks of a diagram's insides are drawn from: the caller knows the tree; a kept opens field says so too.
  const opensOf = (block: ModelNode): boolean => block.opens !== undefined || insides?.has(block.id) === true
  // The lines of the connections, and the boxes their words take up, are worked out as they are for the canvas.
  const routes = routesOf(model, undefined, packs)
  const words = [...routes.values()].flatMap(({ label }) => label ?? [])
  const drawn = drawnBounds(model.nodes.map((node) => shapeBoxOf(model, node, packs)), [...routes.values()], MARGIN)
  // The key to the picture, when it is asked for, goes under the diagram. It is counted in the picture's height, and in its width.
  const legend = options.legend && drawn ? legendOf(model, packs) : null
  // Nothing to draw leaves a plain, empty picture of the usual size.
  const across = (drawn?.w ?? EMPTY.w) + (drawn ? 2 * MARGIN : 0)
  // The edge of a picture cuts whatever runs past it. Where the drawing has not the room the key's words need, the picture is made as
  // wide as them, and the drawing stays in the middle of it. What is added is a whole, even number of units, so that the drawing
  // goes back to where it was on a whole one.
  const spare = Math.max(0, Math.ceil((legend ? keyRoom(legend) : 0) - (across - 2 * MARGIN)))
  const added = spare + (spare % 2)
  const width = across + added
  const left = drawn ? drawn.x - MARGIN - added / 2 : 0
  const top = (drawn?.y ?? 0) - (drawn ? MARGIN : 0)
  const height = (drawn?.h ?? EMPTY.h) + (drawn ? 2 * MARGIN : 0)
  // The ring of a mark is the colour of what is behind it, where anything is.
  const ring = options.look === 'transparent' ? 'none' : colours.canvas
  const key = legend ? legendSvg(legend, left + MARGIN, top + height, width - 2 * MARGIN, colours, ring) : null
  const total = height + (key?.height ?? 0)

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${svgNumber(left)} ${svgNumber(top)} ${svgNumber(width)} ${svgNumber(total)}" width="${svgNumber(width * options.scale)}" height="${svgNumber(total * options.scale)}" font-family="${attribute(colours.font)}">`,
    `<defs><marker id="arrow" viewBox="-10 -10 20 20" refX="0" refY="0" markerWidth="16" markerHeight="16" markerUnits="strokeWidth" orient="auto-start-reverse"><path d="M-9 -5L0 0L-9 5Z" fill="${colours.link}" stroke="${colours.link}" stroke-width="1" stroke-linejoin="round"/></marker>${
      words.length === 0 ? '' : cutUnder(words, { x: left, y: top, w: width, h: height })
    }</defs>`,
  ]
  if (options.look !== 'transparent') {
    // Under the key as well as under the drawing: the key's words are drawn for this colour, and would be hard to read on whatever
    // a picture with a clear band under it is laid, such as a slide.
    parts.push(`<rect class="background" x="${svgNumber(left)}" y="${svgNumber(top)}" width="${svgNumber(width)}" height="${svgNumber(total)}" fill="${colours.canvas}"/>`)
  }
  // Groups first, so what is inside them is drawn over them.
  for (const group of model.nodes.filter(isGroup)) parts.push(groupSvg(model, group, colours))
  // Then the lines, cut under the words; then the words, so that no line is drawn over them.
  parts.push(words.length === 0 ? '<g>' : `<g mask="url(#${LINK_WORDS})">`)
  for (const edge of model.edges) parts.push(edgeSvg(edge, routes.get(edge.id), colours))
  parts.push('</g>')
  for (const edge of model.edges) {
    const route = routes.get(edge.id)
    const edgeWords = wordsOf(edge)
    // Words that come from what a connection says it does are drawn lighter than a label someone wrote, so the two can be told apart.
    if (route?.label && edgeWords) parts.push(wordsSvg(edgeWords, route.lines, route.whole, route.label, colours, !edge.label?.trim()))
  }
  for (const thing of model.nodes) {
    const kind = kindOf(thing)
    if (kind === 'block') parts.push(blockSvg(model, packs, thing, colours, ring, insides, options.statedOnly))
    // A note is drawn over what it may sit on, as a note about it, so it comes after the blocks.
    else if (kind === 'note') parts.push(noteSvg(model, thing, paletteColour(paletteEntry(packs, thing.type)?.colour, colours.link), colours))
  }
  // Last of all, the marks of the groups that open another diagram, so that a block near the corner cannot hide them.
  for (const group of model.nodes.filter(isGroup)) {
    if (opensOf(group)) {
      const { x, y, w } = rectOf(model, group.id)
      parts.push(opensMark(x + w - 1, y + 1, colours, ring))
    }
  }
  if (key) parts.push(key.svg)
  parts.push('</svg>')
  return { svg: `${parts.join('\n')}\n`, left, top, width, height: total }
}

/* ---------------------------------------------------------------------------------------------- */
/* The key to the picture                                                                           */
/* ---------------------------------------------------------------------------------------------- */

const LINE_DASH = { waits: '', sends: ' stroke-dasharray="5 5"', unspecified: ' stroke-dasharray="1 5"' }

/** How the key is set out: in columns of this width, a row this high, with a title above each part. A line's sample, the air after an entry, and where the words of a block start after its tile, are here too. */
const KEY = { size: 12, row: 22, title: 16, column: 200, part: 14, text: 11, line: 44, tile: 26, gap: 24 }

/**
 * The room the key needs across: the longest of what a line means, which is a sentence and not a
 * name, and of the names of the kinds of block after their tiles.
 */
function keyRoom(legend: Legend): number {
  const widest = (words: readonly string[], from: number) => Math.max(0, ...words.map((text) => from + textWidth(text, KEY.size)))
  return Math.max(
    widest(legend.blocks.map((block) => block.label), KEY.tile),
    widest(
      legendLines(legend).map((kind) => LINE_MEANING[kind]),
      KEY.line,
    ),
  )
}

/**
 * The key to the picture under the diagram: each kind of block with its colour and icon, what the
 * two kinds of line mean, the kinds of group, and the mark of another diagram. Only what is in the
 * diagram is in the key. Its height is handed back with it, to be counted in the picture's.
 */
function legendSvg(legend: Legend, x: number, y: number, room: number, colours: ExportColours, ring: string): { svg: string; height: number } | null {
  const lines = legendLines(legend)
  if (legend.blocks.length === 0 && lines.length === 0 && legend.groups.length === 0 && !legend.opens) return null

  const columns = Math.max(1, Math.min(4, Math.floor(room / KEY.column)))
  const parts: string[] = []
  let down = y + KEY.part

  // A title has a line of its own above what it names. It used to be written on the first row under it.
  const title = (words: string) => {
    parts.push(`<text class="legend-title" x="${svgNumber(x)}" y="${svgNumber(down + KEY.title - 4)}" font-size="${KEY.text}" font-weight="700" letter-spacing="0.04em" fill="${colours.inkSoft}">${words}</text>`)
    down += KEY.title
  }
  // Each thing in a part goes across the columns first, then down. What is drawn sits in the middle of its row.
  const place = <T,>(items: readonly T[], draw: (item: T, at: { x: number; y: number }) => string, column = KEY.column) => {
    const across = Math.max(1, Math.min(columns, Math.floor(room / column)))
    items.forEach((item, index) => parts.push(draw(item, { x: x + (index % across) * column, y: down + Math.floor(index / across) * KEY.row + KEY.row / 2 })))
    down += Math.ceil(items.length / across) * KEY.row + KEY.part
  }
  const words = (at: { x: number; y: number }, text: string, from = KEY.tile) =>
    `<text x="${svgNumber(at.x + from)}" y="${svgNumber(at.y)}" dominant-baseline="central" font-size="${KEY.size}" fill="${colours.ink}">${escapeSvgText(text)}</text>`

  if (legend.blocks.length > 0) {
    title('BLOCKS')
    place(legend.blocks, (block, at) => {
      // As on the canvas: a tile in the colour of the type, with its icon on it. A type no pack defines is grey.
      const colour = paletteColour(block.colour, colours.link)
      const icon = iconMarkup(block.icon, 14)?.replaceAll('currentColor', colour)
      const swatch = block.shape
        ? shapeSwatchSvg(block.shape, at.x, at.y - 9, colour)
        : `<rect x="${svgNumber(at.x)}" y="${svgNumber(at.y - 9)}" width="18" height="18" rx="4" fill="${colour}" fill-opacity="0.13"/>`
      return `<g class="legend-block">${swatch}${
        icon ? `<g transform="translate(${svgNumber(at.x + 2)} ${svgNumber(at.y - 7)})">${icon}</g>` : ''
      }${words(at, block.label)}</g>`
    })
  }

  if (lines.length > 0) {
    title('LINES')
    // What a kind of line means is a sentence, wider than a column. So that one is not written over the next, the columns of
    // this part are as wide as the longer sentence, and the second goes under the first where the room has not two of them.
    const column = Math.max(KEY.column, ...lines.map((kind) => KEY.line + textWidth(LINE_MEANING[kind], KEY.size) + KEY.gap))
    place(
      lines,
      (kind, at) => {
        // The ring of a mark is not drawn over nothing.
        return `<g class="legend-line"><path d="M${svgNumber(at.x)} ${svgNumber(at.y)}h34" stroke="${colours.link}" stroke-width="1.5" stroke-linecap="round"${LINE_DASH[kind]}/>${words(at, LINE_MEANING[kind], KEY.line)}</g>`
      },
      column,
    )
  }

  if (legend.groups.length > 0) {
    title('GROUPS')
    place(legend.groups, (kind, at) => {
      const colour = colours.groups[kind]
      return `<g class="legend-group"><rect x="${svgNumber(at.x)}" y="${svgNumber(at.y - 8)}" width="26" height="16" rx="4" fill="${colour}" fill-opacity="0.08" stroke="${colour}" stroke-opacity="0.7" stroke-width="1.5"${GROUP_LINE[kind]}/>${words(at, GROUP_KIND_LABEL[kind], 34)}</g>`
    })
  }

  if (legend.opens) {
    title('MARKS')
    place([OPENS_MEANING], (meaning, at) => `${opensMark(at.x + 10, at.y, colours, ring)}${words(at, meaning)}`)
  }

  return { svg: `<g class="legend">${parts.join('')}</g>`, height: down - y }
}

/** A mask that is white everywhere but over the words on connections, so that lines are cut away under them. */
function cutUnder(words: readonly Rect[], over: Rect): string {
  return `<mask id="${LINK_WORDS}" maskUnits="userSpaceOnUse" x="${svgNumber(over.x)}" y="${svgNumber(over.y)}" width="${svgNumber(over.w)}" height="${svgNumber(over.h)}"><rect x="${svgNumber(over.x)}" y="${svgNumber(over.y)}" width="${svgNumber(over.w)}" height="${svgNumber(over.h)}" fill="white"/>${words
    .map((word) => `<rect x="${svgNumber(word.x - WORDS_MARGIN)}" y="${svgNumber(word.y - WORDS_MARGIN)}" width="${svgNumber(word.w + 2 * WORDS_MARGIN)}" height="${svgNumber(word.h + 2 * WORDS_MARGIN)}" fill="black"/>`)
    .join('')}</mask>`
}

/** The blocks inside a group, in the order of the list. With no group, the ones at the top level. */
function childrenOf(model: Model, parentId?: string): ModelNode[] {
  return model.nodes.filter((node) => {
    if (parentId !== undefined) return node.parent === parentId
    // A block whose parent is missing, or is not a group, is at the top level.
    const parent = node.parent !== undefined ? model.nodes.find((candidate) => candidate.id === node.parent) : undefined
    return parent === undefined || !isGroup(parent)
  })
}

/** How the edge of a group is drawn for its kind: a network is dashed and a zone dotted, as on the canvas. A cluster runs blocks, like a region, and keeps a whole line. */
const GROUP_LINE: Record<GroupKind, string> = { region: '', zone: ' stroke-dasharray="2 6" stroke-linecap="round"', cluster: '', network: ' stroke-dasharray="7 5"', team: '', project: '', generic: ' stroke-dasharray="7 5"' }

/** The size of the word that says what kind of group it is, as on the canvas. */
const GROUP_KIND_SIZE = 11

function groupSvg(model: Model, group: ModelNode, colours: ExportColours): string {
  const { x, y, w, h } = rectOf(model, group.id)
  const kind = groupKind(group)
  const colour = colours.groups[kind]
  // The name takes at most two lines, in the room left of the count and of the word that says what the group is.
  const lines = wrapText(group.name, GROUP_NAME_SIZE, Math.max(60, w - 124), 2)
  return [
    `<rect class="group" x="${svgNumber(x)}" y="${svgNumber(y)}" width="${svgNumber(w)}" height="${svgNumber(h)}" rx="12" fill="${colour}" fill-opacity="0.08" stroke="${colour}" stroke-opacity="0.7" stroke-width="1.5"${GROUP_LINE[kind]}/>`,
    ...lines.map((line, at) => `<text x="${svgNumber(x + 14)}" y="${svgNumber(y + 21 + at * 16)}" font-size="${GROUP_NAME_SIZE}" font-weight="600" letter-spacing="0.02em" fill="${colour}">${escapeSvgText(line)}</text>`),
    // What kind of group it is stands after the name, as it does on the canvas, and level with the name's middle when the name takes two lines.
    `<text x="${svgNumber(x + 14 + Math.max(...lines.map((line) => textWidth(line, GROUP_NAME_SIZE))) + 13)}" y="${svgNumber(y + 21 + (lines.length - 1) * 8)}" font-size="${GROUP_KIND_SIZE}" font-weight="600" letter-spacing="0.03em" fill="${colour}" fill-opacity="0.85">${GROUP_KIND_LABEL[kind].toUpperCase()}</text>`,
  ].join('')
}

function edgeSvg(edge: ModelEdge, route: Route | undefined, colours: ExportColours): string {
  // A connection to a block that is not in the diagram has no line to draw.
  if (!route) return ''
  const call = callOf(edge)
  const dash = LINE_DASH[call === 'sync' ? 'waits' : call === 'async' ? 'sends' : 'unspecified']
  return `<path class="link" d="${route.d}" fill="none" stroke="${colours.link}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"${dash} marker-end="url(#arrow)"/>`
}

/**
 * The words on a connection, in the middle of the box the router gave them and on the lines it set them, which are one where the
 * line had the room. Those that come from what the connection does are lighter than a label. Where the lines do not say all of
 * them, the whole is in the picture, to be read while the words are hovered.
 */
function wordsSvg(words: string, lines: readonly string[], whole: boolean, at: Rect, colours: ExportColours, derived: boolean): string {
  const x = svgNumber(at.x + at.w / 2)
  const y = svgNumber(at.y + at.h / 2)
  const open = `<text class="link-words" x="${x}" y="${y}" text-anchor="middle" dominant-baseline="central" font-size="11.5" font-weight="${derived ? 400 : 500}" fill="${derived ? colours.inkSoft : colours.linkWords}">`
  // One under the other, a line apart, the first lifted by half of what the others add, so that the words stay on the line.
  const set =
    lines.length === 1
      ? escapeSvgText(lines[0] ?? '')
      : lines.map((line, index) => `<tspan x="${x}" dy="${svgNumber(index === 0 ? -((lines.length - 1) * WORDS.height) / 2 : WORDS.height)}">${escapeSvgText(line)}</tspan>`).join('')
  return `${open}${whole ? '' : `<title>${escapeSvgText(words)}</title>`}${set}</text>`
}

function blockSvg(model: Model, packs: readonly PackManifest[], block: ModelNode, colours: ExportColours, ring: string, insides?: ReadonlySet<string>, statedOnly = false): string {
  const { x, y, w, h, shape } = shapeBoxOf(model, block, packs)
  const entry = paletteEntry(packs, block.type)
  // A type no active pack defines is drawn plain and grey, as it is on the canvas.
  const colour = paletteColour(entry?.colour, colours.link)
  const outlined = isKindOf(packs, block.type, 'externalSystem') || !entry
  const lines = blockLines(block.name, blockSummary(packs, block.type, block.props, block.evidence, statedOnly ? 'stated' : 'full'), w, shape)
  const icon = iconMarkup(iconOf(packs, block.type), 18)?.replaceAll('currentColor', colour)
  // A block is never drawn shorter than its words, since it is never shown shorter on the canvas.
  const tall = Math.max(h, blockHeight(lines, shape, block.locked))
  const middle = y + tall / 2
  const dash = outlined ? ' stroke-dasharray="5 4"' : ''
  const markAt = shape === 'card' ? x + w - 1 : x + w - (block.locked ? 50 : 22)

  return [
    '<g>',
    shape !== 'card' ? shapedSvg(shape, x, y, w, tall, colours, dash) : `<rect class="block" x="${svgNumber(x)}" y="${svgNumber(y)}" width="${svgNumber(w)}" height="${svgNumber(tall)}" rx="10" fill="${colours.panel}" stroke="${colours.line}" stroke-width="1"${dash}/>`,
    `<rect x="${svgNumber(x + 12)}" y="${svgNumber(middle - 16)}" width="32" height="32" rx="8" fill="${colour}" fill-opacity="0.13"/>`,
    icon ? `<g transform="translate(${svgNumber(x + 19)} ${svgNumber(middle - 9)})">${icon}</g>` : '',
    // The words are centred in the block, each line where the canvas puts it.
    columned(lines, y + (tall - wordsHeight(lines)) / 2, x + 54, colours),
    // The mark of another diagram sits on the bottom corner, half outside the block, so it takes no room from the words.
    block.opens !== undefined || insides?.has(block.id) === true ? opensMark(markAt, y + tall - 1 - (shape === 'cylinder' ? 4 : 0), colours, ring) : '',
    '</g>',
  ]
    .filter(Boolean)
    .join('')
}

/**
 * A note, as on the canvas: a card in the colour of its type with its words on it, in the room left round them. It is
 * never drawn shorter than its words, since it is never shown shorter on the canvas.
 *
 * On the canvas the browser wraps the words, as it wraps them in the box they are written in. Here there is no browser to
 * measure with, so the estimate in `noteLines` wraps them: a long paragraph may break one line earlier here than there.
 * Nothing is lost either way, since nothing is cut short.
 */
function noteSvg(model: Model, note: ModelNode, colour: string, colours: ExportColours): string {
  const { x, y, w, h } = rectOf(model, note.id)
  const lines = noteLines(note.name, w)
  const tall = Math.max(h, noteHeight(lines))
  return [
    '<g>',
    `<rect class="note" x="${svgNumber(x)}" y="${svgNumber(y)}" width="${svgNumber(w)}" height="${svgNumber(tall)}" rx="8" fill="${colour}" fill-opacity="0.16" stroke="${colour}" stroke-opacity="0.6" stroke-width="1"/>`,
    // Each line sits in the middle of its own height, where the canvas puts it. A line with nothing in it keeps its place.
    `<text font-size="${NOTE_TEXT.size}" font-weight="500" fill="${colours.ink}">${lines
      .map((line, index) => `<tspan x="${svgNumber(x + NOTE_PADDING.x)}" y="${svgNumber(y + NOTE_PADDING.y + NOTE_TEXT.line * (index + 0.5))}" dominant-baseline="central">${escapeSvgText(line)}</tspan>`)
      .join('')}</text>`,
    '</g>',
  ].join('')
}

/** The lines of a block's name from `from` down, then those of the line under it a little lower: each in the middle of its own height. */
function columned(lines: BlockLines, from: number, x: number, colours: ExportColours): string {
  const column = (words: readonly string[], at: number, size: number, height: number, fill: string): string =>
    words.length === 0
      ? ''
      : `<text x="${svgNumber(x)}" font-size="${size}" font-weight="${size === 13 ? 600 : 500}" fill="${fill}">${words
          .map((word, index) => `<tspan x="${svgNumber(x)}" y="${svgNumber(at + height * index + height / 2)}">${escapeSvgText(word)}</tspan>`)
          .join('')}</text>`
  return column(lines.name, from, 13, 17, colours.ink) + column(lines.summary, from + lines.name.length * 17 + 1, 11.5, 15, colours.inkSoft)
}

/** Text for inside an attribute, where a quote would end the attribute. A font's name can hold one. */
const attribute = (text: string) => escapeSvgText(text).replaceAll('"', '&quot;')

/** A palette colour for an attribute: a type's own colour when it is six hex digits, else the fallback. A diagram file can name any text, and an export is opened as a document. */
const paletteColour = (text: string | undefined, fallback: string) => (typeof text === 'string' && /^#[0-9A-Fa-f]{6}$/.test(text) ? text : fallback)
