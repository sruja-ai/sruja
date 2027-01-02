import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { cardDrawer } from './drawer.ts'
import { copyOf } from './fixtures.ts'
import { bareCardPng } from './stock.ts'
import type { CardRequest } from './worker.ts'

const request = (over: Partial<CardRequest> = {}): CardRequest => ({ stock: false, diagram: copyOf({}), author: 'Ada', ...over })
const pngSize = (png: Buffer) => ({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) })

let dir = ''
let resvgUrl = ''
beforeAll(() => {
  dir = mkdtempSync(resolve(tmpdir(), 'card-drawer-'))
  resvgUrl = pathToFileURL(createRequire(import.meta.url).resolve('@resvg/resvg-js')).href
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

/** A worker that answers a stock request with a plain 1200 by 630 picture, and does what `behaviour` says for any other. */
function fakeWorker(behaviour: string): string {
  const file = resolve(dir, `${behaviour.replace(/[^a-z]/g, '')}-${Math.random().toString(36).slice(2)}.mjs`)
  writeFileSync(file, `
import { appendFileSync, writeSync } from 'node:fs'
import { Resvg } from ${JSON.stringify(resvgUrl)}
const answer = () => process.stdout.write(JSON.stringify({ ok: true, png: new Resvg('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><rect width="1200" height="630" fill="#fafbfd"/></svg>').render().asPng().toString('base64'), peakRssBytes: 1 }) + '\\n')
let request = ''
process.stdin.on('data', (chunk) => { request += chunk })
process.stdin.on('end', () => {
  if (JSON.parse(request).stock) return answer()
  ${behaviour}
})
`)
  return file
}

const NOTING = `
  appendFileSync(process.env.CARD_TEST_LOG, process.pid + ' start\\n')
  setTimeout(() => { appendFileSync(process.env.CARD_TEST_LOG, process.pid + ' end\\n'); answer() }, 150)
`
const HANGING = `setInterval(() => {}, 1000)`
// Each of these answers in the end, so only the limit it is run under can be what stopped it.
const FLOODING = `
  const chunk = 'x'.repeat(65536)
  for (let i = 0; i < 960; i++) writeSync(1, chunk)
  appendFileSync(process.env.CARD_TEST_LOG, 'flooded\\n')
  answer()
`
const ALLOCATING = `
  const held = []
  const timer = setInterval(() => { for (let i = 0; i < 64; i++) held.push(new Uint8Array(1024 * 1024)) }, 5)
  setTimeout(() => { clearInterval(timer); answer() }, 800)
`
// Grows the JavaScript heap itself, which the heap limit alone bounds; buffers live outside it, which the memory limit alone bounds.
const GROWING = `
  const held = []
  const timer = setInterval(() => { for (let i = 0; i < 4; i++) held.push(new Array(131072).fill(held.length)) }, 5)
  setTimeout(() => { clearInterval(timer); answer() }, 800)
`

it('draws a diagram in the real worker and says which picture it is', async () => {
  const card = await cardDrawer().draw(request())
  expect(card.drawn).toBe('diagram')
  expect(pngSize(card.png)).toEqual({ width: 1200, height: 630 })
})

it('reports a stock request as stock when the first child draws it', async () => {
  const card = await cardDrawer().draw(request({ stock: true }))
  expect(card.drawn).toBe('stock')
  expect(pngSize(card.png)).toEqual({ width: 1200, height: 630 })
})

it('stops a drawing that runs out of time and gives the stock card', async () => {
  // The limit holds for both children: the one that hangs, and the one that then draws the stock card.
  const card = await cardDrawer({ timeMs: 1_500, worker: fakeWorker(HANGING) }).draw(request())
  expect(card.drawn).toBe('stock')
  expect(pngSize(card.png)).toEqual({ width: 1200, height: 630 })
})

it('stops a drawing that goes over its memory and gives the stock card', async () => {
  let polls = 0
  // Over the limit on the third reading only, so the child that then draws the stock card is left alone.
  const rssOf = () => (++polls === 3 ? 1 << 30 : 1)
  const card = await cardDrawer({ memoryBytes: 8 << 20, pollMs: 20, worker: fakeWorker(ALLOCATING), rssOf }).draw(request())
  expect(card.drawn).toBe('stock')
  expect(polls).toBeGreaterThan(2)
})

it('stops a child whose heap outgrows its limit', async () => {
  const card = await cardDrawer({ heapMiB: 16, worker: fakeWorker(GROWING) }).draw(request())
  expect(card.drawn).toBe('stock')
})

it('stops a child that floods its output, before the flood is done', async () => {
  const log = resolve(dir, 'flood.log')
  process.env.CARD_TEST_LOG = log
  try {
    const card = await cardDrawer({ outputCapBytes: 1 << 20, worker: fakeWorker(FLOODING) }).draw(request())
    expect(card.drawn).toBe('stock')
    expect(existsSync(log)).toBe(false)
  } finally {
    delete process.env.CARD_TEST_LOG
  }
})

it('keeps to one child at a time', async () => {
  const log = resolve(dir, 'turns.log')
  const before = process.env.CARD_TEST_LOG
  process.env.CARD_TEST_LOG = log
  try {
    const drawer = cardDrawer({ worker: fakeWorker(NOTING) })
    const [one, two] = await Promise.all([drawer.draw(request()), drawer.draw(request())])
    expect([one.drawn, two.drawn]).toEqual(['diagram', 'diagram'])
  } finally {
    process.env.CARD_TEST_LOG = before
  }
  const running: Record<string, boolean> = {}
  let atOnce = 0
  for (const event of readFileSync(log, 'utf8').trim().split('\n')) {
    const [pid, kind] = event.split(' ') as [string, string]
    running[pid] = kind === 'start'
    atOnce = Math.max(atOnce, Object.values(running).filter(Boolean).length)
  }
  expect(atOnce).toBe(1)
})

it('gives the brand-only picture when the worker cannot be run', async () => {
  const card = await cardDrawer({ worker: resolve(dir, 'no-such-worker.mjs') }).draw(request())
  expect(card).toEqual({ png: bareCardPng(), drawn: 'bare', peakRssBytes: 0 })
  const wrongNode = await cardDrawer({ worker: fakeWorker(HANGING), execPath: resolve(dir, 'no-such-node') }).draw(request())
  expect(wrongNode.drawn).toBe('bare')
})

it('gives the brand-only picture to a caller beyond the line instead of waiting', async () => {
  const drawer = cardDrawer({ worker: fakeWorker(NOTING), maxWaiting: 0 })
  process.env.CARD_TEST_LOG = resolve(dir, 'beyond.log')
  try {
    const first = drawer.draw(request())
    const second = await drawer.draw(request())
    expect(second.drawn).toBe('bare')
    expect((await first).drawn).toBe('diagram')
  } finally {
    delete process.env.CARD_TEST_LOG
  }
})
