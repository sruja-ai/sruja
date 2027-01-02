import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PUBLIC_LIMITS } from '../../../src/io/publicDiagramFormat.ts'
import type { PublicDiagram, PublicEdge, PublicNode } from '../../../src/io/publicDiagramFormat.ts'
import { publicCopyOf } from '../../../src/io/publicDiagram.ts'
import { cardDrawer } from './drawer.ts'
import type { CardDrawer, DrawnCard } from './drawer.ts'
import type { DrawnPreview } from './drawer.ts'
import { isSlackPreview, type CardRequest, type SlackPreviewRequest } from './worker.ts'
import { cardPacks } from './packs.ts'

/*
 * What it costs to draw a card. On this machine, `prepare` writes one request a line for every
 * bundled example, every limit of a public copy and a few hard labels. Inside the built image the
 * same file reads those lines, draws each through the drawer as the service would, and writes what
 * each took in time and memory. It is a development tool: it is left out of the image and mounted
 * in only to measure.
 */

const AUTHOR = 'Sruja'

type Named = { name: string; request: CardRequest }

/** The requests to measure, one JSON a line. */
export function preparedRequests(root: string): string[] {
  return [...examples(root), ...limits(), ...labels()].map((line) => `${JSON.stringify(line)}\n`)
}

/** Draws each request through `drawer` and reports what each took, one JSON a line. With `outDir`, each picture is written there under its name. */
export async function measuredLines(requests: readonly string[], drawer: CardDrawer, outDir?: string): Promise<string[]> {
  if (outDir !== undefined) mkdirSync(outDir, { recursive: true })
  const lines: string[] = []
  for (const line of requests) {
    const { name, request } = JSON.parse(line) as Named
    const started = performance.now()
    const picture: Picture = isSlackPreview(request)
      ? previewReport(await drawer.preview(request.diagramJson, { animated: (request as SlackPreviewRequest).animated === true }))
      : await drawer.draw(request).then((card) => ({ png: card.png, report: report(card) }))
    const ms = Math.round(performance.now() - started)
    if (outDir !== undefined && picture.png) writeFileSync(resolve(outDir, `${name.replace(/[^a-z0-9]+/gi, '-')}${picture.png.subarray(0, 3).toString('ascii') === 'GIF' ? '.gif' : '.png'}`), picture.png)
    lines.push(`${JSON.stringify({ name, ...picture.report, ms })}\n`)
  }
  return lines
}

type Report = { drawn: DrawnCard['drawn'] | 'preview' | 'none'; width: number; height: number; pngBytes: number; peakRssBytes: number }
type Picture = { png?: Buffer; report: Report }

function report({ png, drawn, peakRssBytes }: DrawnCard): Report {
  return { drawn, width: png.readUInt32BE(16), height: png.readUInt32BE(20), pngBytes: png.length, peakRssBytes }
}

/** A preview has no stand-in: one the worker would not draw is reported as drawn none, not as a stock card. An animated preview is a GIF, whose size is kept where the GIF header keeps it. */
function previewReport(drawn: DrawnPreview | undefined): Picture {
  if (drawn === undefined) return { report: { drawn: 'none', width: 0, height: 0, pngBytes: 0, peakRssBytes: 0 } }
  const gif = drawn.png.subarray(0, 3).toString('ascii') === 'GIF'
  const width = gif ? drawn.png.readUInt16LE(6) : drawn.png.readUInt32BE(16)
  const height = gif ? drawn.png.readUInt16LE(8) : drawn.png.readUInt32BE(20)
  return { png: drawn.png, report: { drawn: 'preview', width, height, pngBytes: drawn.png.length, peakRssBytes: drawn.peakRssBytes } }
}

/* What is prepared */

function modelsIn(parsed: unknown, stem: string, fallbackTitle: string): { name: string; title: string; model: Record<string, unknown> }[] {
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return []
  const record = parsed as Record<string, unknown>
  if (Array.isArray(record.nodes)) return [{ name: `example: ${stem}`, title: fallbackTitle, model: record }]
  if (!Array.isArray(record.diagrams)) return []
  return record.diagrams.flatMap((entry) => {
    if (typeof entry !== 'object' || entry === null) return []
    const item = entry as Record<string, unknown>
    const model = item.model
    if (typeof model !== 'object' || model === null || !Array.isArray((model as Record<string, unknown>).nodes)) return []
    const id = typeof item.id === 'string' ? item.id : 'diagram'
    const title = typeof item.name === 'string' && item.name.trim() !== '' ? item.name : fallbackTitle
    return [{ name: `example: ${stem} (${id})`, title, model: model as Record<string, unknown> }]
  })
}

function examples(root: string): Named[] {
  return readdirSync(resolve(root, 'examples'))
    .filter((file) => file.endsWith('.json'))
    .sort()
    .flatMap((file) => {
      const stem = file.slice(0, -'.json'.length)
      const fallbackTitle = stem.split('-').map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(' ')
      const parsed: unknown = JSON.parse(readFileSync(resolve(root, 'examples', file), 'utf8'))
      return modelsIn(parsed, stem, fallbackTitle).flatMap(({ name, title, model }) => {
        const copy = publicCopyOf(model as unknown as Parameters<typeof publicCopyOf>[0], { title, licence: 'CC-BY-4.0' }, cardPacks)
        // A diagram the sheet would refuse to publish has no public copy to draw; it is not one of these.
        return copy.ok ? [{ name, request: { stock: false, diagram: copy.diagram, author: AUTHOR } }] : []
      })
    })
}

const node = (id: string, type: string, name: string, x: number, y: number, w: number, h: number): PublicNode => ({ id, type, name, layout: { x, y, w, h }, props: {} })
const copy = (nodes: PublicNode[], edges: PublicEdge[] = [], layers?: PublicDiagram['layers']): PublicDiagram => ({ format: 'sruja-public-diagram', version: 1, title: 'Limits', licence: 'CC-BY-4.0', packs: [{ id: 'core' }], nodes, edges, ...(layers === undefined ? {} : { layers }) })
const edge = (id: string, from: string, to: string, over: Partial<PublicEdge> = {}): PublicEdge => ({ id, from, to, props: {}, ...over })
const grid = (count: number, columns: number, w: number, h: number, gap: number, name: (at: number) => string): PublicNode[] =>
  Array.from({ length: count }, (_, at) => node(`n${at + 1}`, 'service', name(at), (at % columns) * (w + gap), Math.floor(at / columns) * (h + gap), w, h))

function limits(): Named[] {
  const blocks = grid(PUBLIC_LIMITS.blocks, 20, 240, 100, 60, (at) => `Service ${at + 1}`)
  const many = grid(20, 5, 240, 100, 60, (at) => `Service ${at + 1}`)
  // Every block to every later one, up to the limit of connections.
  const connections: PublicEdge[] = []
  for (let from = 0; from < many.length && connections.length < PUBLIC_LIMITS.connections; from++) {
    for (let to = from + 1; to < many.length && connections.length < PUBLIC_LIMITS.connections; to++) connections.push(edge(`e${connections.length + 1}`, many[from]!.id, many[to]!.id))
  }
  const corner = PUBLIC_LIMITS.position
  const far = [node('n1', 'service', 'Far corner', -corner, -corner, 1, 1), node('n2', 'database', 'Other corner', corner - 1, corner - 1, 1, 1), node('n3', 'service', 'Orders', 0, 0, 240, 100), node('n4', 'database', 'Ledger', 400, 0, 240, 100)]
  const longest = (chars: number, fill: string) => fill.repeat(chars / fill.length + 1).slice(0, chars)
  // The most a copy may hold of names, labels, waypoints and multibyte letters, to bring it near the limit in bytes.
  const heavy = grid(PUBLIC_LIMITS.blocks, 20, 240, 100, 60, () => longest(PUBLIC_LIMITS.name, 'Wé'))
  const heavyEdges: PublicEdge[] = []
  for (let from = 0; from < heavy.length && heavyEdges.length < PUBLIC_LIMITS.connections; from++) {
    for (let to = from + 1; to < heavy.length && heavyEdges.length < PUBLIC_LIMITS.connections; to++) {
      heavyEdges.push(edge(`e${heavyEdges.length + 1}`, heavy[from]!.id, heavy[to]!.id, {
        label: longest(PUBLIC_LIMITS.label, 'çà'),
        routing: { waypoints: Array.from({ length: 12 }, (_, at) => ({ x: -12345.678 + at * 2000, y: 98765.432 - at * 1500 })) },
      }))
    }
  }
  const groups = [
    { ...node('n1', 'group', longest(PUBLIC_LIMITS.name, 'W'), 0, 0, 1200, 700), props: { kind: 'region' } },
    { ...node('n2', 'group', 'Inner zone', 60, 60, 500, 300), props: { kind: 'zone' }, parent: 'n1' },
    ...grid(6, 3, 200, 80, 80, (at) => `Inside ${at + 1}`).map((inside, at): PublicNode => ({ ...inside, id: `n${at + 3}`, parent: 'n2' })),
  ]
  const layers = [
    { id: 'l1', name: longest(PUBLIC_LIMITS.layer, 'L'), order: 0, orientation: 'column' as const },
    { id: 'l2', name: 'Across the top', order: 1, orientation: 'row' as const },
  ]
  return [
    { name: 'limit: 200 blocks', request: { stock: false, diagram: copy(blocks), author: AUTHOR } },
    { name: 'limit: 300 connections', request: { stock: false, diagram: copy(many, connections), author: AUTHOR } },
    { name: 'limit: position 100000', request: { stock: false, diagram: copy(far), author: AUTHOR } },
    { name: 'limit: bytes', request: { stock: false, diagram: copy(heavy, heavyEdges), author: AUTHOR } },
    { name: 'limit: names 120', request: { stock: false, diagram: copy(grid(9, 3, 240, 100, 60, () => longest(PUBLIC_LIMITS.name, 'W')), [], layers.slice(1)), author: AUTHOR } },
    { name: 'limit: layers and groups', request: { stock: false, diagram: copy(groups, [], layers), author: AUTHOR } },
    { name: 'slack preview: largest', request: largestPreview() },
    { name: 'slack preview: animated: largest', request: largestAnimated() },
  ]
}

/**
 * The largest picture a Slack preview accepts: 100 blocks and 200 connections with the longest names, on a grid
 * measured against the renderer's 2400 by 1800 (it draws to about 2372 by 1717; one step wider or taller is
 * declined), and notes that are carried but never drawn.
 */
function largestPreview(): SlackPreviewRequest {
  const nodes: { id: string; type: string; name: string; notes?: string }[] = []
  const layout: Record<string, { x: number; y: number; w: number; h: number }> = {}
  const edges: { id: string; from: string; to: string; label: string }[] = []
  for (let at = 0; at < 100; at++) {
    nodes.push({ id: `n${at}`, type: 'service', name: `Block ${at} `.padEnd(256, 'W'), ...(at === 0 ? { notes: 'n'.repeat(400 * 1024) } : {}) })
    layout[`n${at}`] = { x: (at % 10) * 205 - 1022, y: Math.floor(at / 10) * 170 - 800, w: 200, h: 70 }
  }
  for (let at = 0; at < 200; at++) edges.push({ id: `e${at}`, from: `n${(at * 7) % 100}`, to: `n${(at * 13 + 5) % 100}`, label: `Link ${at} `.padEnd(32, 'L') })
  return { kind: 'slack-preview', diagramJson: JSON.stringify({ version: 1, nodes, layout, edges }) }
}

/**
 * The largest picture an animated Slack preview accepts: the scene declines more than twelve blocks or
 * twenty-four connections, and the camera is fixed at 960 by 540, so this is the heaviest GIF the worker
 * draws, whatever the stored diagram looks like.
 */
function largestAnimated(): SlackPreviewRequest {
  const nodes: { id: string; type: string; name: string }[] = []
  const layout: Record<string, { x: number; y: number; w: number; h: number }> = {}
  const edges: { id: string; from: string; to: string; label: string }[] = []
  for (let at = 0; at < 12; at++) {
    nodes.push({ id: `n${at}`, type: 'service', name: `Block ${at} `.padEnd(256, 'W') })
    layout[`n${at}`] = { x: (at % 4) * 205 - 512, y: Math.floor(at / 4) * 170 - 340, w: 200, h: 70 }
  }
  for (let at = 0; at < 24; at++) edges.push({ id: `e${at}`, from: `n${at % 12}`, to: `n${(at + 5) % 12}`, label: `Link ${at} `.padEnd(32, 'L') })
  return { kind: 'slack-preview', diagramJson: JSON.stringify({ version: 1, nodes, layout, edges }), animated: true }
}

function labels(): Named[] {
  const one = (name: string, title: string, block: string): Named => ({ name, request: { stock: false, diagram: { ...copy([node('n1', 'service', block, 0, 0, 420, 120)]), title }, author: AUTHOR } })
  return [
    one('label: latin', 'Café Żółć Ωμέγя · orders “v2” — 10× faster…', 'Navrhovatelské účty · РQUIZГФы · Ωμέγя'),
    one('label: wide', 'WWWWW mmmm 1111 |||| ////', 'WWWWW mmmm 1111 |||| //// @@@@'),
    { name: 'stock', request: { stock: true, diagram: copy([node('n1', 'service', 'Orders', 0, 0, 240, 100)]), author: AUTHOR } },
  ]
}

/* The program: `prepare` writes the requests; otherwise the requests are read and the reports written. */

async function main(): Promise<void> {
  if (process.argv[2] === 'prepare') {
    process.stdout.write(preparedRequests(resolve(import.meta.dirname, '../../..')).join(''))
    return
  }
  const chunks: Buffer[] = []
  for await (const chunk of process.stdin) chunks.push(chunk)
  const requests = Buffer.concat(chunks).toString('utf8').split('\n').filter((line) => line.trim() !== '')
  const memoryLimit = process.env.CARD_MEMORY === undefined ? undefined : Number(process.env.CARD_MEMORY)
  const drawer = cardDrawer(memoryLimit !== undefined && Number.isFinite(memoryLimit) && memoryLimit > 0 ? { memoryBytes: memoryLimit } : {})
  const reports = await measuredLines(requests, drawer, process.env.CARD_OUT)
  process.stdout.write(reports.join(''))
}

if (process.argv[1] === fileURLToPath(import.meta.url)) void main()
