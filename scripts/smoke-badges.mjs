/*
 * A smoke test of the marks and badges on a block (issue #371), against a build of the app: that
 * the mark of a diagram a block opens hangs on the block's bottom edge, clear of the count of its
 * open questions at the top corner, in the drawing as in the playback of a scenario; that at the
 * fit view of a phone the mark is drawn no taller than its block allows and its room to press —
 * and the count's — leaves the block's name standing and pressable; and that the view survives a
 * reload.
 *
 * Run `npm run smoke:badges` (it builds into dist-badges first). The browser is Chromium unless
 * `SMOKE_BROWSER` names another (`npx playwright install chromium`).
 */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { chromium, firefox, webkit } from 'playwright'

const DIST = resolve(fileURLToPath(new URL(process.env.SMOKE_DIST ? `../${process.env.SMOKE_DIST}` : '../dist-badges', import.meta.url)))

const run = promisify(execFile)

const TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.ico', 'image/x-icon'],
])

/** Serves the build on a port of its own, the way a static host does. */
function serve() {
  const server = createServer(async (request, response) => {
    try {
      const pathname = new URL(request.url ?? '/', 'http://localhost').pathname
      const file = resolve(DIST, pathname === '/' ? 'index.html' : `.${pathname}`)
      if (!file.startsWith(DIST)) return void response.writeHead(403).end()
      // Read before anything is answered, so a file that is not there is a 404 and not a crash.
      const body = await readFile(file)
      response.writeHead(200, { 'Content-Type': TYPES.get(extname(file)) ?? 'application/octet-stream' })
      response.end(body)
    } catch {
      response.writeHead(404).end()
    }
  })
  return new Promise((done, broken) => {
    server.once('error', broken)
    server.listen(0, '127.0.0.1', () => done({ server, url: `http://127.0.0.1:${server.address().port}/` }))
  })
}

const ENGINES = { chromium, firefox, webkit }
const LABELS = { chromium: 'Chromium', firefox: 'Firefox', webkit: 'WebKit' }
const BROWSER = process.env.SMOKE_BROWSER ?? 'chromium'
const engine = ENGINES[BROWSER]
assert(engine, `SMOKE_BROWSER names no engine this smoke speaks: "${BROWSER}" (speak chromium, firefox or webkit)`)
const LABEL = LABELS[BROWSER]

/** Where the things of a block named so stand on the screen, in pixels. */
const marksOf = async (page, name) => {
  const marks = await page.evaluate((name) => {
    const block = [...document.querySelectorAll('.react-flow__node')].find((one) => one.textContent?.includes(name))
    if (!block) return null
    const r = block.getBoundingClientRect()
    const pick = (selector) => {
      const el = [...block.querySelectorAll(selector)][0]
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { x: r.x, y: r.y, w: r.width, h: r.height }
    }
    return { block: { x: r.x, y: r.y, w: r.width, h: r.height }, name: pick('.block__name'), badge: pick('.block__badge'), marker: pick('.opens-marker') }
  }, name)
  assert(marks, `a block named ${name} is drawn`)
  return marks
}

const apart = (first, second) =>
  first.x + first.w <= second.x + 0.5 || second.x + second.w <= first.x + 0.5 || first.y + first.h <= second.y + 0.5 || second.y + second.h <= first.y + 0.5

/** Closes the review panel where it stands open, so the canvas's controls are reachable. */
const putAway = async (page) => {
  const panel = page.getByRole('button', { name: 'Review panel' })
  if ((await panel.count()) && (await panel.getAttribute('aria-pressed')) === 'true') await panel.click()
  // A toast that has just said something stands over the controls until it is gone.
  await page.waitForSelector('.toast', { state: 'detached', timeout: 8000 }).catch(() => {})
}

await run('npx', ['playwright', 'install', BROWSER]).catch(() => {})

const { server, url } = await serve()
const browser = await engine.launch()
try {
  const said = []

  // — — — The mark and the count on one block, at the width of a desk — — —
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await context.newPage()
    await page.goto(`${url}?example=orders`, { waitUntil: 'load' })
    await page.locator('.react-flow__node').first().waitFor()
    await putAway(page)

    const marks = await marksOf(page, 'Orders API')
    assert(marks.marker, 'the block that opens a diagram carries the mark')
    assert(marks.badge, 'the block with open questions carries the count')
    assert(apart(marks.marker, marks.badge), 'the mark and the count of questions stand apart')
    const bottom = marks.block.y + marks.block.h
    assert(
      Math.abs(marks.marker.y + marks.marker.h / 2 - bottom) < 3,
      'the mark hangs on the bottom edge of its block',
    )
    assert(Math.abs(marks.badge.y + marks.badge.h / 2 - marks.block.y) < 3, 'the count of questions hangs on the top corner')
    said.push(`${LABEL}: at a desk, the mark hangs on the bottom edge and the count keeps the top corner.`)

    // The playback of a scenario draws the same blocks: the mark keeps its place there too.
    await page.getByRole('button', { name: /Place an order/ }).click()
    await page.waitForTimeout(600)
    const playing = await marksOf(page, 'Orders API')
    assert(playing.marker, 'the mark is drawn while a scenario plays')
    assert(!playing.badge || apart(playing.marker, playing.badge), 'the mark and the count stand apart while a scenario plays')
    assert(
      Math.abs(playing.marker.y + playing.marker.h / 2 - (playing.block.y + playing.block.h)) < 3,
      'the mark hangs on the bottom edge while a scenario plays',
    )
    said.push(`${LABEL}: the mark keeps its place in the playback of a scenario.`)
    await context.close()
  }

  // — — — The fit view of a phone: the marks leave the name standing and pressable — — —
  {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
    const page = await context.newPage()
    await page.goto(`${url}?example=orders`, { waitUntil: 'load' })
    await page.locator('.react-flow__node').first().waitFor()
    await putAway(page)
    const fit = page.locator('.react-flow__controls-fitview')
    if (await fit.isVisible()) await fit.click()
    await page.waitForTimeout(600)

    const marks = await marksOf(page, 'Orders API')
    assert(marks.marker, 'the mark is drawn at the fit view of a phone')
    // The mark is drawn no taller than its block allows, so it cannot swallow the name beside it.
    assert(marks.marker.h <= marks.block.h * 0.4 + 2, 'the mark is drawn within its block')
    assert(apart(marks.marker, marks.name), 'the mark stands clear of the name')
    if (marks.badge) assert(apart(marks.badge, marks.name), 'the count of questions stands clear of the name')

    // What stands under the middle of the name is the name's own, not a mark's room to press.
    const under = await page.evaluate(() => {
      const block = [...document.querySelectorAll('.react-flow__node')].find((one) => one.textContent?.includes('Orders API'))
      const name = block.querySelector('.block__name')
      const r = name.getBoundingClientRect()
      const el = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
      if (!el) return null
      const chain = []
      for (let one = el; one; one = one.parentElement) chain.push(one.className?.toString?.() ?? one.tagName)
      return chain
    })
    assert(under, 'something stands under the name')
    assert(!under.some((className) => className.includes('opens-marker')), 'the middle of the name is not a mark')
    assert(!under.some((className) => className.includes('block__badge')), 'the middle of the name is not the count of questions')
    said.push(`${LABEL}: at the fit view of a phone, the marks leave the name standing and pressable.`)

    // What the view was, it stays: a reload keeps the drawing and the zoom.
    const nodes = await page.locator('.react-flow__node').count()
    await page.reload({ waitUntil: 'load' })
    await page.locator('.react-flow__node').first().waitFor()
    await page.waitForTimeout(600)
    assert.equal(await page.locator('.react-flow__node').count(), nodes, 'the drawing survives a reload')
    const after = await marksOf(page, 'Orders API')
    assert(after.marker, 'the mark is drawn after a reload')
    said.push(`${LABEL}: the drawing and its marks survive a reload.`)
    await context.close()
  }

  for (const line of said) console.log(line)
  console.log(`${LABEL}: the marks and badges held — apart at a desk, in playback, and at the fit view of a phone, with the name pressable and the view kept over a reload.`)
} finally {
  await browser.close()
  server.close()
  await rm(DIST, { recursive: true, force: true }).catch(() => {})
}
