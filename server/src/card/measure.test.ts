import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import { publicBytes } from '../../../src/io/publicDiagramFormat.ts'
import { SHARE_MAX_BYTES } from '../../../src/io/shareProtocol.ts'
import { readPublicDiagram } from '../../../src/io/publicDiagramRead.ts'
import { cardDrawer } from './drawer.ts'
import type { DrawnCard } from './drawer.ts'
import { previewModel } from './fixtures.ts'
import { drawableText } from './fonts.ts'
import { measuredLines, preparedRequests } from './measure.ts'
import { cardPacks } from './packs.ts'
import { publicDiagramSvg } from './svg.ts'
import { previewPicture } from '../slackDrawing.ts'
import { isSlackPreview, type CardDrawing, type CardRequest } from './worker.ts'

const ROOT = resolve(import.meta.dirname, '../../..')

type Line = { name: string; request: CardRequest }
const prepared = (): Line[] => preparedRequests(ROOT).map((line) => JSON.parse(line) as Line)
const pngSize = (png: Buffer) => ({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) })

it('prepares a request for each bundled example, each limit of the copy and each kind of label', () => {
  const lines = prepared()
  const names = lines.map((line) => line.name)
  expect(names).toContain('example: order-saga')
  expect(names).toEqual(expect.arrayContaining(['limit: 200 blocks', 'limit: 300 connections', 'limit: position 100000', 'limit: bytes', 'limit: names 120', 'limit: layers and groups', 'label: latin', 'label: wide', 'stock']))
  for (const { name, request } of lines) if (!isSlackPreview(request) && !request.stock) expect(readPublicDiagram(request.diagram, cardPacks), name).toMatchObject({ ok: true })
})

it('builds a copy close to the byte limit, and one at the position limit', () => {
  const bytes = prepared().find((line) => line.name === 'limit: bytes')!
  const size = publicBytes(JSON.stringify((bytes.request as CardDrawing).diagram))
  expect(size).toBeGreaterThan(200_000)
  expect(size).toBeLessThanOrEqual(262_144)
  const far = prepared().find((line) => line.name === 'limit: position 100000')!
  const xs = ((far.request as CardDrawing).diagram as { nodes: { layout: { x: number } }[] }).nodes.map((node) => node.layout.x)
  expect(Math.max(...xs.map(Math.abs))).toBe(100_000)
})

const xml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
const textOf = (svg: string, className: string) =>
  [...svg.matchAll(new RegExp(`<text[^>]*class="${className}"[^>]*>([\\s\\S]*?)</text>`, 'g'))]
    .map(([, inner]) => inner!.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim())

it('shows the title, and the name of every block that has room, for each bundled example', () => {
  const examples = prepared().filter((line) => line.name.startsWith('example: '))
  expect(examples.length).toBeGreaterThan(10)
  for (const { name, request } of examples) {
    if (isSlackPreview(request)) continue
    const diagram = readPublicDiagram(request.diagram, cardPacks)
    if (!diagram.ok) throw new Error(name)
    const card = publicDiagramSvg(diagram.diagram, { author: '', frame: true })
    const firstTitleWord = xml(diagram.diagram.title.split(/\s+/)[0]!)
    expect(textOf(card, 'card-title').join(' '), name).toContain(firstTitleWord)
    // At the page's own size a block 29 or more high holds a line.
    const page = publicDiagramSvg(diagram.diagram, { author: '', frame: false })
    const blockNames = textOf(page, 'block-name').join(' ')
    for (const node of diagram.diagram.nodes) {
      if (drawableText(node.name) === '' || node.layout.h < 29 || node.type === 'group') continue
      const firstNodeWord = xml(drawableText(node.name).trim().split(/\s+/)[0]!)
      if (firstNodeWord === '') continue
      expect(blockNames, `${name}: ${node.id} "${node.name}"`).toContain(firstNodeWord)
    }
  }
})

it('draws each prepared card to a 1200 by 630 picture under 300 kB', async () => {
  const drawer = cardDrawer()
  // A Slack preview is measured by its own test below: it is not a card and has another size.
  const cards = prepared().filter((line) => !isSlackPreview(line.request))
  const lines = await measuredLines(cards.map((line) => JSON.stringify(line)), drawer)
  expect(lines).toHaveLength(cards.length)
  for (const line of lines) {
    const report = JSON.parse(line) as { name: string; drawn: DrawnCard['drawn']; width: number; height: number; pngBytes: number }
    expect([report.width, report.height], report.name).toEqual([1200, 630])
    expect(report.pngBytes, report.name).toBeLessThan(300_000)
    expect(report.pngBytes, report.name).toBeGreaterThan(1_000)
    expect(report.drawn, report.name).toBe(report.name === 'stock' ? 'stock' : 'diagram')
  }
}, 120_000)

it('reports the time, the peak memory and the size of each picture', async () => {
  const lines = await measuredLines([JSON.stringify({ name: 'one', request: { stock: true, diagram: { title: 'Settlement' }, author: 'Ada' } })], cardDrawer())
  const report = JSON.parse(lines[0]!) as { name: string; drawn: string; ms: number; peakRssBytes: number; pngBytes: number }
  expect(report).toMatchObject({ name: 'one', drawn: 'stock' })
  expect(report.ms).toBeGreaterThan(0)
  expect(report.pngBytes).toBeGreaterThan(0)
  expect(report.peakRssBytes).toBeGreaterThan(0)
  expect(pngSize(Buffer.from(await cardDrawer().draw({ stock: true }).then((card) => card.png))).width).toBe(1200)
})

it('prepares a Slack preview that is the largest picture the exporter accepts', () => {
  const line = prepared().find((one) => one.name === 'slack preview: largest')!
  if (!isSlackPreview(line.request)) throw new Error('not a preview')
  const json = line.request.diagramJson
  expect(json.length).toBeLessThanOrEqual(SHARE_MAX_BYTES)
  // What the exporter accepts is fixed. Whether a child on a given machine can draw it within the caps is what
  // the image measurement is for, so that is not asserted here.
  const picture = previewPicture(json)!
  expect(picture.width).toBeGreaterThan(2300)
  expect(picture.height).toBeGreaterThan(1700)
  expect(picture.width).toBeLessThanOrEqual(2400)
  expect(picture.height).toBeLessThanOrEqual(1800)
})

it('reports a preview it drew with the memory its child held, and one the exporter declined as drawn none', async () => {
  const small = `${JSON.stringify({ name: 'small', request: { kind: 'slack-preview', diagramJson: JSON.stringify(previewModel) } })}\n`
  const declined = `${JSON.stringify({ name: 'declined', request: { kind: 'slack-preview', diagramJson: JSON.stringify({ nodes: [] }) } })}\n`
  const [drawn, none] = (await measuredLines([small, declined], cardDrawer())) as [string, string]
  expect(JSON.parse(drawn)).toMatchObject({ drawn: 'preview', width: 1440, height: 382, pngBytes: 17312 })
  expect(JSON.parse(drawn).peakRssBytes).toBeGreaterThan(0)
  expect(JSON.parse(none)).toMatchObject({ drawn: 'none', pngBytes: 0 })
})
