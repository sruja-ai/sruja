import { sequenceOf } from '../model/sequence.ts'
import type { SequenceRow, SequenceScope } from '../model/sequence.ts'
import type { Model } from '../model/types.ts'
import type { Flow } from '../model/types.ts'
import { textWidth, wrapText } from '../model/text.ts'
import type { ExportColours, ExportOptions } from './exports.ts'

/** Ids Mermaid reads as something else, so a block cannot be named with one. */
const MERMAID_WORDS = new Set(['end', 'subgraph', 'graph', 'flowchart', 'direction', 'style', 'class', 'classDef', 'click', 'linkStyle', 'default', 'participant', 'activate', 'deactivate', 'par', 'and', 'note'])

/*
 * The scenario as a picture of lifelines. The sheet on screen and the exported SVG are this same
 * drawing, so the two never show different things. Like the diagram's own picture, it is a plain
 * function of the model and the scenario, and needs nothing from the screen.
 */

/** The names the picture is drawn with: what each block is called, and what each diagram a step goes into is called. */
export type SequenceNames = { block: (id: string, diagramId?: string) => string; diagram: (id: string) => string }

/** The room left round the drawing. */
const MARGIN = 40
/** The height of the box that names a lifeline, and the room under it before the rows start. */
const HEAD = { height: 32, gap: 20 }
/** Between two lifelines. */
const COL_GAP = 150
/** How tall each kind of row is, beside the words it carries. */
const ROW = { message: 44, note: 40, into: 52, branch: 36 }
/** Inside a box of steps that play at the same time: its label, and one line for each part. */
const PAR = { label: 24, part: 40 }
/** How far a word sits from the edge of its box. */
const PAD = { x: 10, y: 8 }

/** The size of the words of a caption, and of a lifeline's name. */
const TEXT = { caption: 12, name: 12.5, label: 11 }

/** A picture with nothing in it. */
const EMPTY = { w: 640, h: 220 }

/**
 * The scenario drawn as lifelines. `names` says what each block and each diagram is called in the
 * words of this drawing, so a step that goes into another diagram can carry its name.
 */
export function sequenceSvgOf(
  model: Model,
  flow: Flow,
  options: ExportOptions & { names: SequenceNames; scope?: SequenceScope },
  colours: ExportColours,
): string {
  const seen = sequenceOf(model, flow, options.scope)
  // Each lifeline runs down the middle of its own column, so the box that names it never hangs off the edge.
  const LEFT = COL_GAP / 2 + 10
  const at = (id: string) => Math.max(0, seen.participants.indexOf(id)) * COL_GAP + LEFT
  const across = seen.participants.length === 0 ? 0 : (seen.participants.length - 1) * COL_GAP
  const name = (id: string) => {
    const info = seen.lifelines.get(id)
    return options.names.block(info?.blockId ?? id, info?.diagramId)
  }
  const hasBands = seen.bands.length > 1
  const bandTop = hasBands ? 28 : 0

  /* ---- The rows, measured first, so the lifelines know where to stop ---- */

  const heights = seen.rows.map((row) => heightOf(row, at, name))
  const body = heights.reduce((sum, own) => sum + own, 0)
  const height = bandTop + HEAD.height + HEAD.gap + body + MARGIN
  const width = Math.max(EMPTY.w, across + COL_GAP + 20)
  const bottom = bandTop + HEAD.height + HEAD.gap + body

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n(width)} ${n(height)}" width="${n(width * options.scale)}" height="${n(height * options.scale)}" font-family="${attribute(colours.font)}">`,
    `<defs><marker id="seq-head" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="9" markerHeight="9" markerUnits="strokeWidth" orient="auto-start-reverse"><path d="M0 0L10 5L0 10Z" fill="${colours.link}"/></marker></defs>`,
  ]
  if (options.look !== 'transparent') {
    parts.push(`<rect class="background" width="${n(width)}" height="${n(height)}" fill="${colours.canvas}"/>`)
  }

  /* ---- Diagram bands across lifelines when a scenario crosses levels ---- */

  if (hasBands) {
    for (const band of seen.bands) {
      if (band.participants.length === 0) continue
      const xs = band.participants.map(at)
      const left = Math.min(...xs) - COL_GAP / 2 + 10
      const right = Math.max(...xs) + COL_GAP / 2 - 10
      const bandWidth = right - left
      const title = wrapText(options.names.diagram(band.diagramId), TEXT.label, bandWidth - 16, 1)[0] ?? options.names.diagram(band.diagramId)
      parts.push(
        `<rect class="seq-band" x="${n(left)}" y="4" width="${n(bandWidth)}" height="20" rx="6" fill="${colours.accentSoft}" stroke="${colours.accent}" stroke-opacity="0.45" stroke-width="1"/>`,
        `<text class="seq-band-name" x="${n(left + bandWidth / 2)}" y="14" text-anchor="middle" dominant-baseline="central" font-size="${TEXT.label}" font-weight="600" fill="${colours.accent}">${escape(title)}</text>`,
      )
    }
  }

  /* ---- The lifelines, under everything the rows draw ---- */

  seen.participants.forEach((id) => {
    const x = at(id)
    const label = wrapText(name(id), TEXT.name, COL_GAP - 24, 1)[0] ?? name(id)
    parts.push(
      `<line class="seq-life" x1="${n(x)}" y1="${n(bandTop + HEAD.height)}" x2="${n(x)}" y2="${n(bottom)}" stroke="${colours.line}" stroke-width="1"/>`,
      `<rect class="seq-head" x="${n(x - COL_GAP / 2 + 10)}" y="${n(bandTop + 4)}" width="${n(COL_GAP - 20)}" height="${HEAD.height - 8}" rx="8" fill="${colours.panel}" stroke="${colours.line}" stroke-width="1"/>`,
      `<text class="seq-head-name" x="${n(x)}" y="${n(bandTop + HEAD.height / 2)}" text-anchor="middle" dominant-baseline="central" font-size="${TEXT.name}" font-weight="600" fill="${colours.ink}">${escape(label)}</text>`,
    )
  })

  /* ---- The rows ---- */

  let y = bandTop + HEAD.height + HEAD.gap
  const tops: number[] = []
  seen.rows.forEach((row, index) => {
    tops.push(y)
    parts.push(drawRow(row, y, { at, across, width, name, diagramOf: options.names.diagram, model }, colours))
    y += heights[index]!
  })

  /* ---- The blocks crossed out, over their lifelines ---- */

  for (const { id, at: row } of seen.downFrom) {
    const x = at(id)
    const cy = (tops[row] ?? bandTop + HEAD.height) + (heights[row] ?? ROW.message) / 2
    parts.push(
      `<g class="seq-cross"><path d="M${n(x - 7)} ${n(cy - 7)}L${n(x + 7)} ${n(cy + 7)}M${n(x + 7)} ${n(cy - 7)}L${n(x - 7)} ${n(cy + 7)}" stroke="${colours.link}" stroke-width="2" stroke-linecap="round"/></g>`,
    )
  }

  parts.push('</svg>')
  return `${parts.join('\n')}\n`
}

/** How tall one row is drawn. */
function heightOf(row: SequenceRow, at: (id: string) => number, name: (id: string) => string): number {
  switch (row.kind) {
    case 'message': {
      const room = Math.max(180, Math.abs(at(row.to) - at(row.from)) - 2 * PAD.x)
      return 22 + wrapText(row.step.caption, TEXT.caption, room, 2).length * 15
    }
    case 'note': {
      const room = noteRoom(row.across, at, name)
      return PAD.y * 2 + wrapText(row.step.caption, TEXT.caption, room - 2 * PAD.x, 4).length * 16
    }
    case 'parallel':
      return PAR.label + row.parts.length * PAR.part + 8
    case 'into':
      return ROW.into
    case 'branch':
      return ROW.branch
  }
}

/** The width a note is drawn across: between the lifelines it sits over, or the whole drawing when it names none. */
function noteRoom(across: readonly string[], at: (id: string) => number, _name: (id: string) => string): number {
  if (across.length === 0) return 0 // whole width, decided where it is drawn
  const xs = across.map(at)
  return Math.max(...xs) - Math.min(...xs)
}

/** The drawing of one row, from its top edge. */
function drawRow(
  row: SequenceRow,
  top: number,
  place: { at: (id: string) => number; across: number; width: number; name: (id: string) => string; diagramOf: (id: string) => string; model: Model },
  colours: ExportColours,
): string {
  switch (row.kind) {
    case 'message':
      return messageSvg(row, top, place, colours)
    case 'note':
      return noteSvg(row.step.caption, row.across, top, place, colours)
    case 'parallel': {
      const span = spanOf(row.parts)
      const left = span.length === 0 ? MARGIN : Math.min(...span.map(place.at)) - COL_GAP / 2 + 10
      const width = span.length === 0 ? place.width - 2 * MARGIN : Math.max(...span.map(place.at)) - Math.min(...span.map(place.at)) + COL_GAP - 20
      const drawn = row.parts
        .map((part, index) => {
          const y = top + PAR.label + index * PAR.part
          if (part.kind === 'message') return messageSvg(part, y, place, colours)
          if (part.kind === 'note') return noteSvg(part.step.caption, part.across, y, place, colours)
          return ''
        })
        .join('')
      // Each part's words sit in a box of its own, side by side across the top of the frame.
      const boxes = sideBySide(row.parts.map((part) => (part.kind === 'branch' ? '' : part.step.caption)), left + PAD.x, top + 4, width - 2 * PAD.x, colours)
      return [
        `<rect class="seq-par" x="${n(left)}" y="${n(top)}" width="${n(width)}" height="${n(PAR.label + row.parts.length * PAR.part + 4)}" rx="8" fill="none" stroke="${colours.accent}" stroke-opacity="0.6" stroke-width="1" stroke-dasharray="4 4"/>`,
        `<text class="seq-par-label" x="${n(left + PAD.x)}" y="${n(top + PAR.label / 2)}" dominant-baseline="central" font-size="${TEXT.label}" font-weight="600" letter-spacing="0.03em" fill="${colours.accent}">At the same time</text>`,
        boxes,
        drawn,
      ].join('')
    }
    case 'into': {
      const x = place.at(row.through)
      const words = place.diagramOf(row.targetDiagram ?? row.through)
      const wide = Math.max(220, textWidth(words, TEXT.name) + textWidth(row.step.caption, TEXT.caption) + 3 * PAD.x)
      return [
        `<rect class="seq-into" x="${n(x - wide / 2)}" y="${n(top + 4)}" width="${n(wide)}" height="${ROW.into - 8}" rx="10" fill="${colours.accentSoft}" stroke="${colours.accent}" stroke-opacity="0.7" stroke-width="1"/>`,
        `<text x="${n(x)}" y="${n(top + 4 + (ROW.into - 8) / 2 - 7)}" text-anchor="middle" dominant-baseline="central" font-size="${TEXT.name}" font-weight="600" fill="${colours.ink}">${escape(words)}</text>`,
        `<text x="${n(x)}" y="${n(top + 4 + (ROW.into - 8) / 2 + 8)}" text-anchor="middle" dominant-baseline="central" font-size="${TEXT.caption}" fill="${colours.inkSoft}">${escape(row.step.caption)}</text>`,
      ].join('')
    }
    case 'branch': {
      const middle = place.width / 2
      return [
        `<line x1="${MARGIN}" y1="${n(top + ROW.branch / 2)}" x2="${n(place.width - MARGIN)}" y2="${n(top + ROW.branch / 2)}" stroke="${colours.accent}" stroke-opacity="0.4" stroke-width="1" stroke-dasharray="6 5"/>`,
        `<rect x="${n(middle - 120)}" y="${n(top + 4)}" width="240" height="${ROW.branch - 8}" rx="8" fill="${colours.canvas}" stroke="${colours.accent}" stroke-opacity="0.4" stroke-width="1"/>`,
        `<text x="${n(middle)}" y="${n(top + ROW.branch / 2)}" text-anchor="middle" dominant-baseline="central" font-size="${TEXT.label}" font-weight="600" fill="${colours.accent}">From here it goes its own way</text>`,
      ].join('')
    }
  }
}

/** The arrow of a step that travels a connection: full when it waits for an answer, dashed when it sends. */
function messageSvg(
  row: Extract<SequenceRow, { kind: 'message' }>,
  top: number,
  place: { at: (id: string) => number; name: (id: string) => string },
  colours: ExportColours,
): string {
  const from = place.at(row.from)
  const to = place.at(row.to)
  const room = Math.max(180, Math.abs(to - from) - 2 * PAD.x)
  const lines = wrapText(row.step.caption, TEXT.caption, room, 2)
  const y = top + 12 + lines.length * 15
  // The arrow is drawn from the block the step leaves to the one it reaches, so an answer points back the way it came.
  const [x1, x2] = [from, to]
  return [
    `<line class="seq-line" x1="${n(x1)}" y1="${n(y)}" x2="${n(x2)}" y2="${n(y)}" stroke="${colours.link}" stroke-width="1.5"${row.waits ? '' : ' stroke-dasharray="6 4"'} marker-end="url(#seq-head)"/>`,
    ...lines.map((line, index) => `<text class="seq-words" x="${n(Math.min(from, to) + PAD.x)}" y="${n(top + 10 + index * 15)}" font-size="${TEXT.caption}" fill="${colours.inkSoft}">${escape(line)}</text>`),
  ].join('')
}

/** Words across the blocks named, or across the whole drawing when none are named. */
function noteSvg(
  caption: string,
  across: readonly string[],
  top: number,
  place: { at: (id: string) => number; across: number; width: number },
  colours: ExportColours,
): string {
  const whole = across.length === 0
  const xs = across.map(place.at)
  const left = whole ? MARGIN : Math.min(...xs) - COL_GAP / 2 + 10
  // A note over one lifeline is never narrower than this, so its words are not broken sooner than they must be.
  const wide = whole ? place.width - 2 * MARGIN : Math.max(240, Math.max(...xs) - Math.min(...xs) + COL_GAP - 20)
  const lines = wrapText(caption, TEXT.caption, wide - 2 * PAD.x, 4)
  const tall = PAD.y * 2 + lines.length * 16
  return [
    `<rect class="seq-note" x="${n(left)}" y="${n(top + 2)}" width="${n(wide)}" height="${tall - 4}" rx="8" fill="${colours.panel}" stroke="${colours.line}" stroke-width="1"/>`,
    ...lines.map(
      (line, index) =>
        `<text x="${n(left + PAD.x)}" y="${n(top + PAD.y + 4 + index * 16 + 7)}" dominant-baseline="central" font-size="${TEXT.caption}" fill="${colours.ink}">${escape(line)}</text>`,
    ),
  ].join('')
}

/** Words said at once, each in a box of its own, side by side as far as there is room. */
function sideBySide(captions: readonly string[], left: number, top: number, room: number, colours: ExportColours): string {
  const wide = captions.map((caption) => textWidth(caption, TEXT.label) + 2 * PAD.x)
  const total = wide.reduce((sum, own) => sum + own, 0)
  const spare = Math.max(0, room - total)
  const each = captions.length === 0 ? 0 : spare / captions.length
  const parts: string[] = []
  let x = left
  captions.forEach((caption, index) => {
    const width = wide[index]! + each
    parts.push(
      `<rect x="${n(x)}" y="${n(top)}" width="${n(width)}" height="${PAR.label}" rx="6" fill="${colours.accentSoft}" fill-opacity="0.7" stroke="none"/>`,
      `<text x="${n(x + width / 2)}" y="${n(top + PAR.label / 2)}" text-anchor="middle" dominant-baseline="central" font-size="${TEXT.label}" fill="${colours.ink}">${escape(caption)}</text>`,
    )
    x += width
  })
  return parts.join('')
}

/** The lifelines a row's parts are drawn between. */
function spanOf(parts: readonly SequenceRow[]): string[] {
  const ids = parts.flatMap((part) => (part.kind === 'message' ? [part.from, part.to] : part.kind === 'note' ? part.across : []))
  return [...new Set(ids)]
}

const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

/* ---------------------------------------------------------------------------------------------- */
/* Mermaid                                                                                          */
/* ---------------------------------------------------------------------------------------------- */

/**
 * The scenario as a Mermaid sequenceDiagram: the blocks as participants, an arrow for each step
 * that travels a connection (full when it waits for an answer, dashed when it sends), `Note over`
 * for the rest, `par` for the steps that play at the same time, and `deactivate` for a block
 * crossed out. Nothing is lost but its exact places.
 */
export function mermaidSequenceOf(
  model: Model,
  flow: Flow,
  names: SequenceNames = { block: (id) => model.nodes.find((node) => node.id === id)?.name ?? id, diagram: () => '' },
  scope?: SequenceScope,
): string {
  const seen = sequenceOf(model, flow, scope)
  // A block whose id Mermaid would misread goes by its place in the list, which is the same wherever it is used.
  const alias = new Map(seen.participants.map((id, index) => [id, /^[A-Za-z_][A-Za-z0-9_-]*$/.test(id) && !MERMAID_WORDS.has(id) ? id : `n${index}`]))
  const first = seen.participants[0]
  const last = seen.participants.at(-1)
  const across = (ids: readonly string[]) => {
    if (ids.length === 0) return first !== undefined && last !== undefined ? `${alias.get(first)},${alias.get(last)}` : ''
    const named = ids.filter((id) => alias.has(id))
    if (named.length === 0) return ''
    return named.length === 1 ? alias.get(named[0]!) : `${alias.get(named[0]!)},${alias.get(named.at(-1)!)}`
  }
  const lines: string[] = ['sequenceDiagram']

  if (seen.bands.length > 1) {
    for (const band of seen.bands) {
      // `transparent` first, so Mermaid never reads a leading word of the diagram's name — "Red" in
      // "Red team services" — as the box's colour and leaves it out of the name.
      lines.push(`box transparent ${mermaidWords(names.diagram(band.diagramId) || band.diagramId)}`)
      for (const id of band.participants) {
        const info = seen.lifelines.get(id)
        lines.push(`participant ${alias.get(id)} as ${mermaidWords(names.block(info?.blockId ?? id, info?.diagramId))}`)
      }
      lines.push('end')
    }
  } else {
    for (const id of seen.participants) {
      const info = seen.lifelines.get(id)
      lines.push(`participant ${alias.get(id)} as ${mermaidWords(names.block(info?.blockId ?? id, info?.diagramId))}`)
    }
  }

  const draw = (row: SequenceRow, out: string[]): void => {
    switch (row.kind) {
      case 'message':
        out.push(`${alias.get(row.from)}${row.waits ? '->>' : '-->>'}${alias.get(row.to)}: ${mermaidWords(row.step.caption)}`)
        return
      case 'note': {
        const over = across(row.across)
        if (over !== '') out.push(`Note over ${over}: ${mermaidWords(row.step.caption)}`)
        return
      }
      case 'parallel': {
        const parts = row.parts
        parts.forEach((part, index) => {
          out.push(`${index === 0 ? 'par' : 'and'} ${mermaidWords(part.kind === 'branch' ? '' : part.step.caption)}`)
          draw(part, out)
        })
        out.push('end')
        return
      }
      case 'into': {
        const over = across([row.through])
        if (over !== '') out.push(`Note over ${over}: ${mermaidWords(row.step.caption)}`)
        return
      }
      case 'branch': {
        const over = across([])
        if (over !== '') out.push(`Note over ${over}: From here it goes its own way`)
        return
      }
    }
  }

  seen.rows.forEach((row, at) => {
    draw(row, lines)
    // A block crossed out is crossed from this row on. Mermaid draws no cross for a deactivation,
    // so the crossing is said over the lifeline, where a reader of the picture sees it.
    for (const { id, at: from } of seen.downFrom) {
      if (from === at) lines.push(`Note over ${alias.get(id)}: down`)
    }
  })

  return `${lines.join('\n')}\n`
}

/** Words for Mermaid: one line of them, with nothing it would read as its own. */
function mermaidWords(text: string): string {
  return text.replaceAll('\n', ' ').replaceAll(';', ',').replace(/\s+/g, ' ').trim()
}

/** Text for inside an attribute, where a quote would end the attribute. A font's name can hold one. */
const attribute = (text: string) => escape(text).replaceAll('"', '&quot;')

/** A number for the picture: rounded, and without a trailing ".0". */
const n = (value: number) => String(Math.round(value * 100) / 100)
