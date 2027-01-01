import type { TimelineStep } from '../model/scenarioTimeline.ts'
import { wrapText } from '../model/text.ts'
import { escapeSvgText, svgNumber } from './exportSvgBlocks.ts'
import type { ExportColours } from './exports.ts'
import { hiddenStep } from './scenarioSvgStyle.ts'
import type { Keys, Writer } from './scenarioSvgStyle.ts'

/*
 * The band under the picture of a scenario: a header line and the words of the step for every
 * kept step, wrapped to the room the picture leaves round them, and the height that holds the
 * fullest of them and the still caption, so nothing is cut and the frame does not change size
 * between steps.
 */

/** The band under the picture: how far its words sit in, the header zone, a line of words, the air under them, and the size of the caption's words. */
export const BAND = { pad: 48, header: 16, line: 15, foot: 12, words: 12 }

/** The size of the header line and of the still caption, which read one size smaller than the words of the step. */
const HEADER_SIZE = 11

/** The lines a text breaks into at the room the picture leaves round its words. */
export const wrappedLines = (text: string, size: number, room: number): string[] => text.split('\n').flatMap((line) => wrapText(line, size, room))

/** What one kept step says: the header above its words, the words themselves, and the step they belong to. */
export type BandStep = { header: string; words: string; step: TimelineStep }

/** The lines of a band text set one under the other: the first where it is asked for, the rest a line lower. */
const setLines = (lines: readonly string[], x: number, y: number, size: number, weight: number, fill: string, lower: 'dy' | 'own'): string => {
  const open = `<text x="${svgNumber(x)}"${lower === 'dy' ? ` y="${svgNumber(y)}"` : ''} font-size="${size}" font-weight="${weight}" fill="${fill}">`
  const spans = lines
    .map((line, at) =>
      lower === 'dy'
        ? `<tspan x="${svgNumber(x)}"${at > 0 ? ` dy="${BAND.line}"` : ''}>${escapeSvgText(line)}</tspan>`
        : `<tspan x="${svgNumber(x)}" y="${svgNumber(y + BAND.line * at)}">${escapeSvgText(line)}</tspan>`,
    )
    .join('')
  return lines.length === 0 ? '' : `${open}${spans}</text>`
}

/** The one line under the picture naming the scenario: the group the animation hides and reduced motion leaves standing. */
export function stillCaption(at: { top: number; inset: number }, lines: readonly string[], colours: ExportColours): string {
  return `<g class="anim-still">${setLines(lines, at.inset, at.top + 12, HEADER_SIZE, 700, colours.inkSoft, 'dy')}</g>`
}

/**
 * The band's pieces: for every kept step, its header and its words wrapped to the room the
 * picture leaves, each shown only inside its own window; and the height of the band, which is
 * the header zone, the most lines any step and the still caption take, and the air under them.
 */
export function captionBand(steps: readonly BandStep[], still: readonly string[], at: { top: number; inset: number; room: number }, colours: ExportColours, write: Writer, keys: Keys): { band: number; captions: string[] } {
  const most = Math.max(0, ...steps.map((own) => wrappedLines(own.header, HEADER_SIZE, at.room).length + wrappedLines(own.words, BAND.words, at.room).length), still.length)
  const captions = steps.map((own) => {
    const header = wrappedLines(own.header, HEADER_SIZE, at.room)
    const words = wrappedLines(own.words, BAND.words, at.room)
    // The words begin a line below the last line of the header, where one header line puts them where they always were.
    const drawn = [
      setLines(header, at.inset, at.top + 12, HEADER_SIZE, 700, colours.inkSoft, 'dy'),
      setLines(words, at.inset, at.top + 12 + BAND.line * header.length, BAND.words, 400, colours.ink, 'own'),
    ].join('')
    return `<g class="anim-caption">${hiddenStep(write, keys, '.anim-caption', own.step)}${drawn}</g>`
  })
  return { band: BAND.header + most * BAND.line + BAND.foot, captions }
}

/** Keep the headline and claim at phone reading size. Grow the shared frame instead of truncating prose. */
export function briefCaption(step: TimelineStep, ink: string) {
  const scene = step.frame.step!.scene!
  const heading = wrappedLines(scene.heading || scene.purpose, 40, 624)
  const words = wrappedLines(step.frame.caption, 30, 624)
  let baseline = 74
  const lines = (parts: string[], size: number, weight: number, height: number) => parts.map((line) => {
    baseline += height
    return `<text x="40" y="${baseline}" font-size="${size}" font-weight="${weight}" fill="${ink}">${escapeSvgText(line)}</text>`
  }).join('')
  const title = lines(heading, 40, 700, 48)
  baseline += 14
  const body = lines(words, 30, 400, 39)
  return { text: title + body, height: baseline + 38, long: heading.length > 1 || words.length > 4 }
}
