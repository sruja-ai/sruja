import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { Resvg } from '@resvg/resvg-js'
import { readPublicDiagram } from '../../../src/io/publicDiagramRead.ts'
import { SHARE_MAX_BYTES } from '../../../src/io/shareProtocol.ts'
import { CARD_FONT, fontFile } from './fonts.ts'
import { cardPacks } from './packs.ts'
import { publicDiagramSvg, stockCardSvg } from './svg.ts'
import { cleanAuthorName } from '../showcaseText.ts'

/*
 * The child that draws: one request in, one answer out. This is the only place the rasteriser is loaded, so
 * the service itself never carries it: a card loads it here, in a process of its own, and so does an opt-in
 * Slack preview, from the first preview on. A refusal names only what the format's own reader names, so
 * nothing from a file reaches a log through it.
 */

/** An opt-in Slack preview: the stored diagram of a pinned version, drawn as its entry picture. With `animated`, one GIF of its entry picture in motion. */
export type SlackPreviewRequest = { kind: 'slack-preview'; diagramJson: string; animated?: boolean }
/** A card: the stock picture, or a public copy framed with its author. */
export type CardDrawing = { stock: boolean; diagram?: unknown; author?: string }
export type CardRequest = CardDrawing | SlackPreviewRequest
export type CardAnswer = { ok: true; png: string; peakRssBytes: number } | { ok: false; reason: string }

export function isSlackPreview(request: CardRequest): request is SlackPreviewRequest {
  return (request as SlackPreviewRequest).kind === 'slack-preview'
}

/**
 * The most of a request that is read, so a caller cannot make the child hold more than a copy and a little.
 * A Slack preview carries a whole diagram, at most `SHARE_MAX_BYTES`, and a quote in it is written as two characters.
 */
const REQUEST_MOST_BYTES = 2 * SHARE_MAX_BYTES + 1024

export async function answerCard(request: unknown): Promise<CardAnswer> {
  if (typeof request !== 'object' || request === null) return { ok: false, reason: 'the request is not readable' }
  if (isSlackPreview(request as CardRequest)) {
    const preview = request as SlackPreviewRequest
    return previewAnswer(preview.diagramJson, preview.animated === true)
  }
  if (typeof (request as CardDrawing).stock !== 'boolean') return { ok: false, reason: 'the request is not readable' }
  const { stock, diagram, author } = request as CardDrawing
  const name = cleanAuthorName(author)
  if (diagram !== undefined && typeof diagram !== 'object') return { ok: false, reason: 'the request is not readable' }
  try {
    return stock ? stockAnswer(diagram, name) : diagramAnswer(diagram, name)
  } catch {
    return { ok: false, reason: 'the picture could not be drawn' }
  }
}

async function previewAnswer(diagramJson: unknown, animated: boolean): Promise<CardAnswer> {
  if (typeof diagramJson !== 'string') return { ok: false, reason: 'the request is not readable' }
  try {
    // Loaded here and only here, so a card's child never carries the exporter: it costs the heaviest card 41 MiB.
    const { previewPicture, previewScene } = await import('../slackDrawing.ts')
    // The picture the service drew before the worker did: the light theme, DejaVu Sans, and no more than Slack's block.
    const previewFont = createRequire(import.meta.url).resolve('dejavu-fonts-ttf/ttf/DejaVuSans.ttf')
    if (animated) {
      // The animated GIF: twelve frames at 480 pixels wide, one palette, the same 2.4-second period the service drew first.
      // Kept inside a card's draw so it needs no allowance of its own: about 145 MiB beside 188 MiB for the largest static picture.
      const scene = previewScene(diagramJson)
      if (!scene) return { ok: false, reason: 'the picture could not be drawn' }
      const code: import('../gifenc.ts').GifEncoderLibrary = createRequire(import.meta.url)('gifenc')
      const encoder = code.GIFEncoder()
      let palette: number[][] | undefined
      for (let frame = 0; frame < 12; frame++) {
        const phase = frame / 12
        const svg = scene.frame(0.36 + 0.14 * Math.sin(phase * Math.PI * 2), phase)
        const { pixels, width, height } = new Resvg(svg, { fitTo: { mode: 'width', value: 480 }, font: { loadSystemFonts: false, fontFiles: [previewFont] } }).render()
        palette ??= code.quantize(pixels, 128)
        encoder.writeFrame(code.applyPalette(pixels, palette), width, height, { palette: frame === 0 ? palette : undefined, delay: 200, repeat: 1 })
      }
      encoder.finish()
      return { ok: true, png: Buffer.from(encoder.bytes()).toString('base64'), peakRssBytes: peakResidentBytes() }
    }
    const picture = previewPicture(diagramJson)
    if (!picture) return { ok: false, reason: 'the picture could not be drawn' }
    const zoom = Math.min(3, 1440 / picture.width, 1080 / picture.height)
    const png = new Resvg(picture.svg, { fitTo: { mode: 'zoom', value: zoom }, font: { loadSystemFonts: false, fontFiles: [previewFont] } }).render().asPng()
    return { ok: true, png: png.toString('base64'), peakRssBytes: peakResidentBytes() }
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

/** The most memory this process has held, in bytes. Node reports it in kilobytes on Linux and macOS alike. */
function peakResidentBytes(): number {
  return process.resourceUsage().maxRSS * 1024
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
    answer = await answerCard(JSON.parse(Buffer.concat(chunks).toString('utf8').split('\n')[0] ?? 'null'))
  } catch {
    answer = { ok: false, reason: 'the request is not readable' }
  }
  process.stdout.write(`${JSON.stringify(answer)}\n`)
  if (!answer.ok) process.exitCode = 1
}

if (process.argv[1] === fileURLToPath(import.meta.url)) void main()
