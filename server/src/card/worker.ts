import { fileURLToPath } from 'node:url'
import { Resvg } from '@resvg/resvg-js'
import { readPublicDiagram } from '../../../src/io/publicDiagramRead.ts'
import { CARD_FONT, fontFile } from './fonts.ts'
import { cardPacks } from './packs.ts'
import { publicDiagramSvg, stockCardSvg } from './svg.ts'
import { cleanAuthorName } from '../showcaseText.ts'

/*
 * The child that draws a card: one request in, one answer out. The service itself never carries the
 * rasteriser at start: a card loads it here, in a process of its own, and the opt-in Slack preview
 * is the one other place, loaded lazily from the first preview on. A refusal names only what the
 * format's own reader names, so nothing from a file reaches a log through it.
 */

export type CardRequest = { stock: boolean; diagram?: unknown; author?: string }
export type CardAnswer = { ok: true; png: string; peakRssBytes: number } | { ok: false; reason: string }

/** The most of a request that is read, so a caller cannot make the child hold more than a copy and a little. */
const REQUEST_MOST_BYTES = 512 * 1024

export function answerCard(request: unknown): CardAnswer {
  if (typeof request !== 'object' || request === null || typeof (request as CardRequest).stock !== 'boolean') return { ok: false, reason: 'the request is not readable' }
  const { stock, diagram, author } = request as CardRequest
  const name = cleanAuthorName(author)
  if (diagram !== undefined && typeof diagram !== 'object') return { ok: false, reason: 'the request is not readable' }
  try {
    return stock ? stockAnswer(diagram, name) : diagramAnswer(diagram, name)
  } catch {
    return { ok: false, reason: 'the picture could not be drawn' }
  }
}

function diagramAnswer(diagram: unknown, author: string): CardAnswer {
  if (diagram === undefined) return { ok: false, reason: 'the copy is missing' }
  const read = readPublicDiagram(diagram, cardPacks)
  if (!read.ok) return read
  return rasterise(publicDiagramSvg(read.diagram, { author, frame: true }))
}

/** The card with only its frame. A copy the reader refuses gives it no title rather than one that was not looked at. */
function stockAnswer(diagram: unknown, author: string): CardAnswer {
  const read = diagram === undefined ? undefined : readPublicDiagram(diagram, cardPacks)
  const title = read?.ok ? read.diagram.title : ''
  return rasterise(stockCardSvg(title, author))
}

function rasterise(svg: string): CardAnswer {
  const png = new Resvg(svg, { font: { fontFiles: [fontFile()], loadSystemFonts: false, defaultFontFamily: CARD_FONT.family } }).render().asPng()
  return { ok: true, png: png.toString('base64'), peakRssBytes: peakResidentBytes() }
}

/** The most memory this process has held, in bytes. Linux reports it in kilobytes and macOS in bytes. */
function peakResidentBytes(): number {
  const most = process.resourceUsage().maxRSS
  return process.platform === 'darwin' ? most : most * 1024
}

/** Reads one request from the standard input and writes one answer to the standard output. Ends with status 1 on a request it could not read. */
async function main(): Promise<void> {
  const chunks: Buffer[] = []
  let read = 0
  for await (const chunk of process.stdin) {
    read += chunk.length
    if (read > REQUEST_MOST_BYTES) break
    chunks.push(chunk)
  }
  let answer: CardAnswer
  try {
    answer = answerCard(JSON.parse(Buffer.concat(chunks).toString('utf8').split('\n')[0] ?? 'null'))
  } catch {
    answer = { ok: false, reason: 'the request is not readable' }
  }
  process.stdout.write(`${JSON.stringify(answer)}\n`)
  if (!answer.ok) process.exitCode = 1
}

if (process.argv[1] === fileURLToPath(import.meta.url)) void main()
