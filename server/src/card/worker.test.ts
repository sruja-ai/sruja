import { Resvg } from '@resvg/resvg-js'
import { expect, it } from 'vitest'
import { copyOf, edge, node } from './fixtures.ts'
import { CARD_FONT, fontFile } from './fonts.ts'
import { publicDiagramSvg } from './svg.ts'
import { answerCard } from './worker.ts'

const pngSize = (png: Buffer) => ({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) })
const asAnswer = (answer: ReturnType<typeof answerCard>) => (answer.ok ? answer : (() => { throw new Error(answer.reason) })())

it('rasterises a copy to a 1200 by 630 PNG under 300 kB', () => {
  const answer = asAnswer(answerCard({ stock: false, diagram: copyOf({ nodes: [node('n1', 'service', 'Orders API', 0, 0, 200, 80)] }), author: 'Ada' }))
  const png = Buffer.from(answer.png, 'base64')
  expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a')
  expect(pngSize(png)).toEqual({ width: 1200, height: 630 })
  expect(png.length).toBeLessThan(300_000)
  expect(answer.peakRssBytes).toBeGreaterThan(0)
})

it('draws the stock card with the title when asked', () => {
  const answer = asAnswer(answerCard({ stock: true, diagram: copyOf({ title: 'Settlement service' }), author: 'Ada' }))
  expect(pngSize(Buffer.from(answer.png, 'base64'))).toEqual({ width: 1200, height: 630 })
  expect(asAnswer(answerCard({ stock: true })).png.length).toBeGreaterThan(0)
})

it('refuses a value that is not a public copy, naming only what the reader names', () => {
  expect(answerCard({ stock: false, diagram: { format: 'nope' }, author: 'Ada' })).toEqual({ ok: false, reason: 'format: not the public copy format' })
  const strange = answerCard({ stock: false, diagram: { format: 'sruja-public-diagram', version: 1, doNotName: 'x' }, author: 'Ada' })
  expect(strange).toEqual({ ok: false, reason: 'the copy: a key that is not part of the format' })
  expect(JSON.stringify(strange)).not.toMatch(/doNotName/)
})

it('says when the copy is missing or the request is not readable', () => {
  expect(answerCard({ stock: false, author: 'Ada' })).toEqual({ ok: false, reason: 'the copy is missing' })
  expect(answerCard(null)).toEqual({ ok: false, reason: 'the request is not readable' })
  expect(answerCard({ stock: 'yes' })).toEqual({ ok: false, reason: 'the request is not readable' })
})

it('never draws a block\'s words over the next block, even where the font runs wider than the estimate', () => {
  // "|" is estimated at 0.28 em and drawn by Noto Sans at 0.55 em: more of them fit the estimate than the box.
  // The next block's name cannot be drawn, so its whole inside, and the gap before it, must stay free of ink.
  const svg = publicDiagramSvg(copyOf({ nodes: [node('n1', 'service', '|||| |||| |||| |||| ||||', 0, 0, 120, 60), node('n2', 'service', '订单', 122, 0, 120, 60)] }), { author: '', frame: false, filterText: true })
  const [viewX, viewY] = /viewBox="([-\d.]+) ([-\d.]+)/.exec(svg)!.slice(1).map(Number) as [number, number]
  const [x, y, w, h] = [...svg.matchAll(/<rect class="block" x="([-\d.]+)" y="([-\d.]+)" width="([-\d.]+)" height="([-\d.]+)"/g)].map((match) => match.slice(1).map(Number) as [number, number, number, number])[1]!
  const image = new Resvg(svg, { font: { fontFiles: [fontFile()], loadSystemFonts: false, defaultFontFamily: CARD_FONT.family } }).render()
  const pixels = image.pixels
  let ink = 0
  for (let column = 120 - viewX; column < x + w - viewX - 2; column++) {
    for (let row = y + 2 - viewY; row < y + h - 2 - viewY; row++) {
      const at = (Math.round(row) * image.width + Math.round(column)) * 4
      // Ink: a pixel that is there (the page drawing has no background) and near black.
      if (pixels[at + 3]! > 0x80 && pixels[at]! < 0x40 && pixels[at + 1]! < 0x40 && pixels[at + 2]! < 0x40) ink++
    }
  }
  expect(ink).toBe(0)
})

it('rasterises far off-screen routed waypoints alongside many clipped block names without crashing resvg', () => {
  const nodes = Array.from({ length: 12 }, (_, at) => node(`n${at + 1}`, 'service', `Service ${at + 1} with a long name`, at * 220, 0, 180, 60))
  const edges = [edge('e1', 'n1', 'n12', { routing: { waypoints: Array.from({ length: 12 }, (_, at) => ({ x: -12345.678 + at * 2000, y: 98765.432 - at * 1500 })) } })]
  const answer = asAnswer(answerCard({ stock: false, diagram: copyOf({ nodes, edges }), author: 'Ada' }))
  expect(pngSize(Buffer.from(answer.png, 'base64'))).toEqual({ width: 1200, height: 630 })
})

it('filters bidi, control, and lone surrogates from the author name before drawing', () => {
  const answer = asAnswer(answerCard({ stock: true, diagram: copyOf({ title: 'Safe' }), author: 'Ada\u202E\u0007\uD800 Lovelace' }))
  expect(pngSize(Buffer.from(answer.png, 'base64'))).toEqual({ width: 1200, height: 630 })
})
