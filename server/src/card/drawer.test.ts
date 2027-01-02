import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { cardDrawer } from './drawer.ts'
import { copyOf, previewModel } from './fixtures.ts'
import { bareCardPng } from './stock.ts'
import type { CardDrawing } from './worker.ts'

const request = (over: Partial<CardDrawing> = {}): CardDrawing => ({ stock: false, diagram: copyOf({}), author: 'Ada', ...over })
const pngSize = (png: Buffer) => ({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) })

let dir = ''
let blankPngBase64 = ''
beforeAll(() => {
  dir = mkdtempSync(resolve(tmpdir(), 'card-drawer-'))
  blankPngBase64 = bareCardPng().toString('base64')
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

/** A worker that answers a stock request with a 1200 by 630 picture without loading native resvg, and does what `behaviour` says for any other. */
function fakeWorker(behaviour: string): string {
  const file = resolve(dir, `${behaviour.replace(/[^a-z]/g, '')}-${Math.random().toString(36).slice(2)}.mjs`)
  writeFileSync(file, `
import { appendFileSync, writeSync } from 'node:fs'
const answer = () => process.stdout.write(JSON.stringify({ ok: true, png: ${JSON.stringify(blankPngBase64)}, peakRssBytes: 1 }) + '\\n')
let request = ''
process.stdin.on('data', (chunk) => { request += chunk })
process.stdin.on('end', () => {
  if (JSON.parse(request).stock) return answer()
  ${behaviour}
})
`)
  return file
}

const noting = (log: string) => `
  appendFileSync(${JSON.stringify(log)}, process.pid + ' start\\n')
  setTimeout(() => { appendFileSync(${JSON.stringify(log)}, process.pid + ' end\\n'); answer() }, 150)
`
const HANGING = `setInterval(() => {}, 1000)`
// Each of these answers in the end, so only the limit it is run under can be what stopped it.
const flooding = (log: string) => `
  const chunk = 'x'.repeat(65536)
  for (let i = 0; i < 960; i++) writeSync(1, chunk)
  appendFileSync(${JSON.stringify(log)}, 'flooded\\n')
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
  const card = await cardDrawer({ outputCapBytes: 1 << 20, worker: fakeWorker(flooding(log)) }).draw(request())
  expect(card.drawn).toBe('stock')
  expect(existsSync(log)).toBe(false)
})

it('keeps to one child at a time', async () => {
  const log = resolve(dir, 'turns.log')
  const drawer = cardDrawer({ worker: fakeWorker(noting(log)) })
  const [one, two] = await Promise.all([drawer.draw(request()), drawer.draw(request())])
  expect([one.drawn, two.drawn]).toEqual(['diagram', 'diagram'])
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
  const drawer = cardDrawer({ worker: fakeWorker(noting(resolve(dir, 'beyond.log'))), maxWaiting: 0 })
  const first = drawer.draw(request())
  const second = await drawer.draw(request())
  expect(second.drawn).toBe('bare')
  expect((await first).drawn).toBe('diagram')
})

it('returns a picture without rejecting or spawning when the request cannot be serialised', async () => {
  const log = resolve(dir, 'unserialisable.log')
  const card = await cardDrawer({ worker: fakeWorker(noting(log)) }).draw(request({ diagram: { bad: BigInt(1) } }))
  expect(card.drawn).toBe('bare')
  expect(pngSize(card.png)).toEqual({ width: 1200, height: 630 })
  expect(existsSync(log)).toBe(false)
})

it('does not pass parent environment secrets into the worker', async () => {
  const out = resolve(dir, 'env-keys.json')
  const secretKey = 'TURNSTILE_SECRET_KEY'
  const before = process.env[secretKey]
  process.env[secretKey] = 'dummy-secret-value'
  try {
    const worker = fakeWorker(`
      import('node:fs').then(({ writeFileSync }) => {
        writeFileSync(${JSON.stringify(out)}, JSON.stringify(Object.keys(process.env)))
        answer()
      })
    `)
    const card = await cardDrawer({ worker }).draw(request())
    expect(card.drawn).toBe('diagram')
    const keys = JSON.parse(readFileSync(out, 'utf8')) as string[]
    expect(keys).not.toContain(secretKey)
  } finally {
    if (before === undefined) delete process.env[secretKey]
    else process.env[secretKey] = before
  }
})

it('returns the brand-only picture without crashing when spawn hits EMFILE', () => {
  const drawerUrl = pathToFileURL(resolve(import.meta.dirname, './drawer.ts')).href
  const script = `
    import fs from 'node:fs'
    import { cardDrawer } from ${JSON.stringify(drawerUrl)}
    const held = []
    try { while (true) held.push(fs.openSync('/dev/null', 'r')) } catch {}
    let drawn = 'unset'
    try {
      const card = await cardDrawer().draw({ stock: true })
      drawn = card.drawn
    } finally {
      for (const fd of held) { try { fs.closeSync(fd) } catch {} }
    }
    process.stdout.write(drawn + '\\n')
  `
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', timeout: 10_000 })
  expect(out.trim()).toBe('bare')
})

it('returns bare when queueWaitMs expires without leaking the slot', async () => {
  const log = resolve(dir, 'queue-timeout.log')
  const drawer = cardDrawer({ worker: fakeWorker(noting(log)), queueWaitMs: 30, maxWaiting: 2 })
  const first = drawer.draw(request())
  const timedOut = await drawer.draw(request())
  expect(timedOut.drawn).toBe('bare')
  expect((await first).drawn).toBe('diagram')
  // Slot must be released cleanly so a subsequent draw succeeds.
  expect((await drawer.draw(request())).drawn).toBe('diagram')
})

it('honours caller AbortSignal while queued and while running without leaking slots', async () => {
  const log = resolve(dir, 'abort-queued.log')
  const drawer = cardDrawer({ worker: fakeWorker(noting(log)), queueWaitMs: 5_000, maxWaiting: 2 })
  const first = drawer.draw(request())
  const queuedAbort = new AbortController()
  const queued = drawer.draw(request(), { signal: queuedAbort.signal })
  queuedAbort.abort()
  expect((await queued).drawn).toBe('bare')
  expect((await first).drawn).toBe('diagram')

  const runDrawer = cardDrawer({ worker: fakeWorker(HANGING), timeMs: 5_000 })
  const runAbort = new AbortController()
  const running = runDrawer.draw(request(), { signal: runAbort.signal })
  setTimeout(() => runAbort.abort(), 50)
  expect((await running).drawn).toBe('bare')
  expect((await cardDrawer({ worker: fakeWorker(noting(resolve(dir, 'after-abort.log'))) }).draw(request())).drawn).toBe('diagram')
})

it('falls back from oversized PNG renders to stock and then bare', async () => {
  const oversized = Buffer.alloc(bareCardPng().byteLength + 2048, 0x42).toString('base64')
  const bigDiagramWorker = resolve(dir, `big-diagram-${Math.random().toString(36).slice(2)}.mjs`)
  writeFileSync(bigDiagramWorker, `
    const big = ${JSON.stringify(oversized)}
    const small = ${JSON.stringify(blankPngBase64)}
    let request = ''
    process.stdin.on('data', (chunk) => { request += chunk })
    process.stdin.on('end', () => {
      const png = JSON.parse(request).stock ? small : big
      process.stdout.write(JSON.stringify({ ok: true, png, peakRssBytes: 1 }) + '\\n')
    })
  `)
  // stock PNG fits within maxPngBytes while diagram PNG exceeds it.
  const stockFallback = await cardDrawer({ worker: bigDiagramWorker, maxPngBytes: bareCardPng().byteLength + 10 }).draw(request())
  expect(stockFallback.drawn).toBe('stock')
  expect(stockFallback.png.byteLength).toBeLessThanOrEqual(bareCardPng().byteLength + 10)

  // Both exceed tiny cap -> bare card fallback.
  const bareFallback = await cardDrawer({ worker: bigDiagramWorker, maxPngBytes: 16 }).draw(request())
  expect(bareFallback.drawn).toBe('bare')
})

/** A worker that answers with something that is not an answer, and exits well. */
function garbageWorker(): string {
  const file = resolve(dir, `garbage-${Math.random().toString(36).slice(2)}.mjs`)
  writeFileSync(file, `process.stdin.resume(); process.stdin.on('end', () => { process.stdout.write('not json\\n') })\n`)
  return file
}

it('draws a Slack preview in the real worker, with no picture but the preview', async () => {
  const drawn = await cardDrawer().preview(JSON.stringify(previewModel))
  expect(drawn && createHash('sha256').update(drawn.png).digest('hex')).toBe('8bcce2a0e03fe96712b6fa85b18af4ee4fd29814b9b56efbe19c574266205951')
  expect(drawn?.peakRssBytes).toBeGreaterThan(0)
})

it('draws a Slack preview in one child and starts no stock child for it', async () => {
  const log = resolve(dir, 'preview-once.log')
  expect(await cardDrawer({ worker: fakeWorker(noting(log)) }).preview('{}')).toBeDefined()
  expect(readFileSync(log, 'utf8').trim().split('\n')).toHaveLength(2)
})

it('answers a preview nothing when the child hangs, crashes or cannot start, with no second child', async () => {
  const log = resolve(dir, 'preview-faults.log')
  expect(await cardDrawer({ timeMs: 1_500, worker: fakeWorker(HANGING) }).preview('{}')).toBeUndefined()
  expect(await cardDrawer({ worker: garbageWorker() }).preview('{}')).toBeUndefined()
  expect(await cardDrawer({ execPath: '/nonexistent/node' }).preview('{}')).toBeUndefined()
  expect(existsSync(log)).toBe(false)
})

it('answers a preview nothing at once when the line is full', async () => {
  const drawer = cardDrawer({ maxWaiting: 0, timeMs: 1_500, worker: fakeWorker(HANGING) })
  const order: string[] = []
  const [first, second] = await Promise.all([drawer.preview('{}').then((png) => { order.push('first'); return png }), drawer.preview('{}').then((png) => { order.push('second'); return png })])
  expect([first, second]).toEqual([undefined, undefined])
  expect(order).toEqual(['second', 'first'])
})

it('does not hold a preview to the picture size cap a card is held to', async () => {
  // A card over the cap falls back to stock and then to the bare picture; a preview has no fallback and no card cap.
  expect((await cardDrawer({ maxPngBytes: 10 }).draw(request())).drawn).toBe('bare')
  const drawn = await cardDrawer({ maxPngBytes: 10 }).preview(JSON.stringify(previewModel))
  expect(drawn?.png.length).toBe(17312)
  expect(drawn?.peakRssBytes).toBeGreaterThan(0)
})

it('holds an animated preview to its own memory allowance, above a card\'s', async () => {
  // A child whose readings say 100 MiB is over a card's 8 MiB allowance, so a static preview is stopped…
  const rssOf = () => 100 * 1024 * 1024
  expect(await cardDrawer({ memoryBytes: 8 << 20, pollMs: 20, rssOf }).preview('{}')).toBeUndefined()
  // …and under the animated allowance the same reading leaves the GIF to be drawn.
  const drawer = cardDrawer({ memoryBytes: 8 << 20, previewMemoryBytes: 224 << 20, pollMs: 20, timeMs: 30_000, rssOf })
  const gif = await drawer.preview(JSON.stringify(previewModel), { animated: true })
  expect(gif?.png.subarray(0, 6).toString('ascii')).toBe('GIF89a')
})

it('reads a preview request as large as the largest diagram, full of quotes', async () => {
  // A stored diagram is at most 512 KiB of text. This one is 255 KiB of quotation marks, written as 512 KiB of
  // escaped quotes, and the request writes each of those as two characters again: about 1 MiB on the wire. The
  // exporter leaves notes out, so the picture is the small one.
  const json = JSON.stringify({ ...previewModel, nodes: previewModel.nodes.map((one, at) => (at === 0 ? { ...one, notes: '"'.repeat(255 * 1024) } : one)) })
  expect(json.length).toBeLessThanOrEqual(512 * 1024)
  const drawn = await cardDrawer().preview(json)
  expect(drawn && createHash('sha256').update(drawn.png).digest('hex')).toBe('8bcce2a0e03fe96712b6fa85b18af4ee4fd29814b9b56efbe19c574266205951')
  expect(drawn?.peakRssBytes).toBeGreaterThan(0)
})

it('runs a card and a preview one after the other, never two children at once', async () => {
  const log = resolve(dir, 'line.log')
  const drawer = cardDrawer({ worker: fakeWorker(noting(log)) })
  await Promise.all([drawer.draw(request()), drawer.preview('{}')])
  expect(readFileSync(log, 'utf8').trim().split('\n').map((line) => line.split(' ')[1])).toEqual(['start', 'end', 'start', 'end'])
})
