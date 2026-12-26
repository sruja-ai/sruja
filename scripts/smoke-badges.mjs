/*
 * A smoke test of the marks and badges on a block (issue #371), against a build of the app: that
 * the mark of a diagram a block opens hangs on the block's bottom edge, clear of the count of its
 * open questions at the top corner, in the drawing as in the playback of a scenario; that at a
 * far-out zoom the mark stays within its block, clear of the lock chip and of the last line of a
 * block whose words fill it; that at the fit view of a phone the mark is drawn no taller than its
 * block allows and its room to press — and the count's — leaves the block's name standing and
 * pressable, while the count keeps its own middle to press even in editing on a touch pointer;
 * and that the view survives a reload.
 *
 * Run `npm run smoke:badges` (it builds into dist-badges first, and leaves it there, ignored, as
 * the other smokes leave theirs). The browser is Chromium unless `SMOKE_BROWSER` names another
 * (`npx playwright install chromium`). The script removes no folder when it is done: `SMOKE_DIST`
 * may name any folder, the checkout itself included.
 */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { chromium, firefox, webkit } from 'playwright'
import { checkHeader } from './smoke-header.mjs'

const DIST = resolve(fileURLToPath(new URL(process.env.SMOKE_DIST ? `../${process.env.SMOKE_DIST}` : '../dist-badges', import.meta.url)))

const run = promisify(execFile)

/** The example opens as the system overview on a phone-sized screen (#932); the walk resumes the drawing from there. */
async function resumeIfLanded(page) {
  await page.locator('.ovpage, .ovpage-loading, .react-flow__node').first().waitFor()
  // The landing says itself a frame after the blocks are measured: let it settle before asking what is on show.
  await page.waitForTimeout(500)
  if ((await page.locator('.ovpage, .ovpage-loading').count()) > 0) {
    await page.getByRole('button', { name: /Resume diagram/ }).click()
    await page.locator('.ovpage').waitFor({ state: 'detached' })
  }
  await page.locator('.react-flow__node').first().waitFor()
}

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

/** Where the things of a block named so — or whose id is so — stand on the screen, in pixels. */
const marksOf = async (page, name) => {
  const marks = await page.evaluate((name) => {
    const block = [...document.querySelectorAll('.react-flow__node')].find(
      (one) => one.textContent?.includes(name) || one.getAttribute('data-id') === name,
    )
    if (!block) return null
    const r = block.getBoundingClientRect()
    const pick = (selector) => {
      const el = [...block.querySelectorAll(selector)][0]
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { x: r.x, y: r.y, w: r.width, h: r.height }
    }
    return { block: { x: r.x, y: r.y, w: r.width, h: r.height }, name: pick('.block__name'), summary: pick('.block__summary'), badge: pick('.block__badge'), marker: pick('.opens-marker'), icon: pick('.opens-marker svg'), count: pick('.opens-marker__counts'), chip: pick('.block__lock') }
  }, name)
  assert(marks, `a block named ${name} is drawn`)
  return marks
}

const apart = (first, second) =>
  first.x + first.w <= second.x + 0.5 || second.x + second.w <= first.x + 0.5 || first.y + first.h <= second.y + 0.5 || second.y + second.h <= first.y + 0.5

/** A second grid row used to let the count spill below the marker, even while its button fit. */
const checkCount = ({ marker, icon, count, summary, block }) => {
  assert(marker && icon && count, 'the drill-down marker shows its icon and open question count')
  assert(icon.x + icon.w <= count.x, 'the icon and count share one row without colliding')
  for (const part of [icon, count]) {
    assert(part.x >= marker.x && part.x + part.w <= marker.x + marker.w, 'the content fits the marker width')
    assert(part.y >= marker.y && part.y + part.h <= marker.y + marker.h, 'the content fits the marker height')
  }
  assert(marker.x + marker.w < block.x + block.w, 'the marker clears the right border')
  if (summary) assert(summary.y + summary.h < marker.y, 'there is a gap below the summary')
}

/** Where the canvas's view stands: its pan and zoom, as React Flow writes them on the viewport. */
const viewportOf = (page) =>
  page.evaluate(() => {
    const viewport = document.querySelector('.react-flow__viewport')
    if (!viewport) return null
    const transform = getComputedStyle(viewport).transform
    if (!transform || transform === 'none') return { x: 0, y: 0, zoom: 1 }
    const matrix = new DOMMatrix(transform)
    return { x: matrix.e, y: matrix.f, zoom: matrix.a }
  })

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
  await checkHeader(browser, url)
  const said = []

  // — — — The mark and the count on one block, at the width of a desk — — —
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await context.newPage()
    await page.goto(`${url}?example=orders`, { waitUntil: 'load' })
    await page.locator('.react-flow__node').first().waitFor()
    await putAway(page)

    const marks = await marksOf(page, 'Orders API')
    checkCount(marks)
    assert(marks.marker, 'the block that opens a diagram carries the mark')
    assert(marks.badge, 'the block with open questions carries the count')
    assert(apart(marks.marker, marks.badge), 'the mark and the count of questions stand apart')
    const bottom = marks.block.y + marks.block.h
    assert(
      Math.abs(marks.marker.y + marks.marker.h / 2 - bottom) < 3,
      'the mark hangs on the bottom edge of its block',
    )
    assert(Math.abs(marks.badge.y + marks.badge.h / 2 - marks.block.y) < 3, 'the count of questions hangs on the top corner')
    if (marks.summary) assert(apart(marks.marker, marks.summary), 'the mark stands clear of the summary')
    said.push(`${LABEL}: at a desk, the mark hangs on the bottom edge and the count keeps the top corner.`)

    // A selected block keeps its resize corner at every zoom: the handle answers over the mark's
    // room to press, so the corner resizes instead of opening the diagram.
    const chainAt = (page, part) =>
      page.evaluate((part) => {
        const selected = [...document.querySelectorAll('.react-flow__node.selected')].find((one) => one.textContent?.includes('Orders API'))
        if (!selected) return null
        const target = part === 'corner' ? selected : selected.querySelector('.block__badge')
        if (!target) return null
        const r = target.getBoundingClientRect()
        if (r.width === 0 || r.height === 0) return null
        const el = part === 'corner' ? document.elementFromPoint(r.right - 2, r.bottom - 2) : document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
        if (!el) return null
        const chain = []
        for (let one = el; one; one = one.parentElement) chain.push(one.className?.toString?.() ?? one.tagName)
        return chain
      }, part)
    const node = page.locator('.react-flow__node').filter({ hasText: 'Orders API' }).first()
    await node.click()
    await page.waitForSelector('.react-flow__node.selected', { timeout: 4000 })
    // At the initial zoom where the advisory count is shown, its middle hits the count and the corner is the resize handle.
    const nearCorner = await chainAt(page, 'corner')
    assert(nearCorner?.some((className) => String(className).includes('block__resize-handle')), `the corner of a selected block is the resize handle, not ${nearCorner?.[0]}`)
    const nearCount = await chainAt(page, 'badge')
    assert(nearCount?.some((className) => String(className).includes('block__badge')), `the middle of the count of a selected block is the count, not ${nearCount?.[0]}`)

    const zoomOut = page.locator('.react-flow__controls-zoomout')
    // The first view can be fitted before or after the review panel closes, so the number of steps to pass 55% differs.
    for (let at = 0; at < 6 && (at < 3 || (await viewportOf(page)).zoom >= 0.55); at += 1) {
      await zoomOut.click()
      await page.waitForTimeout(200)
      checkCount(await marksOf(page, 'Orders API'))
    }
    const corner = await chainAt(page, 'corner')
    assert(corner, 'something answers at the corner of a selected block')
    assert(
      corner.some((className) => String(className).includes('block__resize-handle')),
      `the corner of a selected block is the resize handle, not ${corner[0]}`,
    )
    // At the far-out zoom below 55%, advisory counts hide by design.
    assert.equal(await page.locator('.canvas[data-zoom-detail="low"]').count(), 1, 'zooming out past 55% enters low-zoom detail')
    assert.equal(
      await page.evaluate(() => {
        const selected = [...document.querySelectorAll('.react-flow__node.selected')].find((one) => one.textContent?.includes('Orders API'))
        const count = selected?.querySelector('.block__badge')
        return count ? getComputedStyle(count).display : null
      }),
      'none',
      'the advisory count is hidden at the far-out zoom',
    )
    // A blocking count stays visible and pressable in its own middle at the same far-out zoom.
    const savedOrders = await page.evaluate(() => {
      const saved = JSON.parse(localStorage.getItem('sruja') ?? '{}')
      const diagram = saved.diagrams?.find((one) => one.id === saved.open)
      const orders = diagram?.model?.nodes?.find((one) => one.name?.includes('Orders API'))
      if (orders) orders.evidence = { timeoutMs: { origin: 'inferred', tool: 'outline import' } }
      return JSON.stringify(saved)
    })
    const blockingContext = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const blockingPage = await blockingContext.newPage()
    await blockingPage.addInitScript((saved) => localStorage.setItem('sruja', saved), savedOrders)
    await blockingPage.goto(url, { waitUntil: 'load' })
    await blockingPage.locator('.react-flow__node').first().waitFor()
    await putAway(blockingPage)
    await blockingPage.locator('.react-flow__node').filter({ hasText: 'Orders API' }).first().click()
    await blockingPage.waitForSelector('.react-flow__node.selected', { timeout: 4000 })
    const blockingZoomOut = blockingPage.locator('.react-flow__controls-zoomout')
    for (let at = 0; at < 6 && (at < 3 || (await viewportOf(blockingPage)).zoom >= 0.55); at += 1) {
      await blockingZoomOut.click()
      await blockingPage.waitForTimeout(200)
    }
    assert.equal(await blockingPage.locator('.canvas[data-zoom-detail="low"]').count(), 1, 'blocking check enters low-zoom detail')
    const blockingPress = await chainAt(blockingPage, 'badge')
    assert(
      blockingPress?.some((className) => String(className).includes('block__badge') && String(className).includes('is-blocking')),
      `the middle of a blocking count stays visible and pressable at low zoom, not ${blockingPress?.[0]}`,
    )
    await blockingContext.close()
    said.push(`${LABEL}: the corner of a selected block resizes at every zoom; the count keeps its middle where shown, advisory hides at low zoom, and blocking stays pressable.`)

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

  // — — — Locking a block that carries a mark — — —
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await context.newPage()
    // Two blocks of the same words and the same size, one of them opening a diagram, at the
    // narrowest width a block may take. Locking must ask the marked one for no more room than it
    // asks the plain one: the mark hangs on the edge and takes no room from the words.
    const CORE = { id: 'core', version: '1.0.0' }
    const at = { w: 140, h: 80 }
    const tall = { w: 140, h: 400 }
    // A tall block that is wide as well, so the cap of its mark's scale is asked of the height:
    // at the narrowest width the cap falls exactly where a fixed offset would put the mark, and
    // the chip clearance of a wide one is what tells the scale-aware step from a fixed one.
    const wide = { w: 300, h: 400 }
    // The narrowest block there is, whose words fill it: three name lines and three summary lines
    // leave 15.5 units below them (blockText.ts).
    const full = { w: 140, h: 128 }
    const model = { version: 1, nodes: [], edges: [], layout: {}, dismissed: [], packs: [CORE], level: 'containers' }
    const root = {
      id: 'lock-root',
      name: 'Lock system',
      model: {
        version: 1,
        nodes: [
          { id: 'alpha', type: 'service', name: 'Alpha', props: {}, opens: 'in-alpha' },
          { id: 'beta', type: 'service', name: 'Beta', props: {} },
          { id: 'gamma', type: 'service', name: 'Gamma', props: {}, opens: 'in-gamma' },
          { id: 'delta', type: 'service', name: 'Delta', props: {}, opens: 'in-delta' },
          { id: 'epsilon', type: 'service', name: 'Customer Order Processing', props: { instances: 3, stateless: true, autoscaling: true }, opens: 'in-epsilon' },
        ],
        edges: [],
        layout: {
          alpha: { x: 0, y: 0, ...at },
          beta: { x: 220, y: 0, ...at },
          gamma: { x: 0, y: 260, ...wide },
          delta: { x: 420, y: 260, ...tall },
          epsilon: { x: 640, y: 260, ...full },
        },
        dismissed: [],
        packs: [CORE],
        level: 'containers',
      },
      viewport: { x: 0, y: 0, zoom: 1 },
      savedAt: Date.now(),
      systemId: 'lock-sys',
      parent: null,
    }
    const inside = { ...root, id: 'in-alpha', name: 'Inside alpha', model, parent: { diagramId: 'lock-root', blockId: 'alpha' } }
    const insideGamma = { ...root, id: 'in-gamma', name: 'Inside gamma', model, parent: { diagramId: 'lock-root', blockId: 'gamma' } }
    const insideDelta = { ...root, id: 'in-delta', name: 'Inside delta', model, parent: { diagramId: 'lock-root', blockId: 'delta' } }
    const insideEpsilon = { ...root, id: 'in-epsilon', name: 'Inside epsilon', model, parent: { diagramId: 'lock-root', blockId: 'epsilon' } }
    const saved = {
      version: 3,
      open: 'lock-root',
      prefs: { panelOpen: false, paletteOpen: false },
      diagrams: [root, inside, insideGamma, insideDelta, insideEpsilon],
      systems: { 'lock-sys': { id: 'lock-sys', name: 'Lock', rootDiagramId: 'lock-root', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() } },
      lastOpenedSystemId: 'lock-sys',
    }
    await page.addInitScript(data => {
      if (!localStorage.getItem('sruja')) localStorage.setItem('sruja', JSON.stringify(data))
      localStorage.setItem('sruja:tips', 'put away')
    }, saved)
    await page.goto(url)
    await page.locator('.react-flow__node').first().waitFor()
    await putAway(page)
    await page.waitForTimeout(400)

    const heights = () =>
      page.evaluate(() => {
        const of = (name) => [...document.querySelectorAll('.react-flow__node')].find((one) => one.textContent?.includes(name))?.getBoundingClientRect().height ?? null
        return { marked: of('Alpha'), plain: of('Beta') }
      })
    const toggleLock = async (name, item) => {
      await page.locator('.react-flow__node').filter({ hasText: name }).first().click({ button: 'right' })
      await page.getByRole('menuitem', { name: item }).click()
      await page.waitForTimeout(250)
    }
    assert((await heights()).marked !== null, 'the marked block is drawn')
    const markedCarriesTheMark = await page.evaluate(() => {
      const one = [...document.querySelectorAll('.react-flow__node')].find((el) => el.textContent?.includes('Alpha'))
      return Boolean(one?.querySelector('.opens-marker'))
    })
    assert(markedCarriesTheMark, 'the block that opens a diagram carries the mark')

    const atRest = await heights()
    assert(
      Math.abs(atRest.marked - atRest.plain) < 1,
      `at rest the two blocks stand the same size (marked ${atRest.marked}, plain ${atRest.plain})`,
    )
    await toggleLock('Alpha', 'Lock')
    await toggleLock('Beta', 'Lock')
    const locked = await heights()
    assert(
      Math.abs(locked.marked - locked.plain) < 1,
      `locking asks a marked block for no more room than a plain one (marked ${locked.marked}, plain ${locked.plain})`,
    )
    const lockedMarks = await marksOf(page, 'Alpha')
    assert(lockedMarks.chip, 'the locked block carries the lock chip')
    assert(
      Math.abs(lockedMarks.chip.x + lockedMarks.chip.w - (lockedMarks.block.x + lockedMarks.block.w - 6)) < 3,
      'the chip keeps the bottom corner it always had',
    )
    assert(lockedMarks.marker.x + lockedMarks.marker.w <= lockedMarks.chip.x + 0.5, 'the mark stands left of the chip')
    await toggleLock('Alpha', 'Unlock')
    await toggleLock('Beta', 'Unlock')
    const back = await heights()
    assert(Math.abs(back.marked - atRest.marked) < 1 && Math.abs(back.plain - atRest.plain) < 1, 'unlocking gives both blocks their size back')
    said.push(`${LABEL}: locking a marked block costs no more room than locking a plain one.`)

    // At a far-out zoom the mark is counter-scaled up to keep it legible, so the locked step must
    // grow with it and the mark's scale must be capped by the block's width as well as its height:
    // the drawn mark stays inside a tall narrow block and clear of the lock chip even at the lowest zoom.
    await toggleLock('Gamma', 'Lock')
    const zoomOut = page.locator('.react-flow__controls-zoomout')
    const zoomOutTo = async (least) => {
      for (let at = 0; at < 20; at += 1) {
        if (!(await zoomOut.isVisible())) break
        const view = await viewportOf(page)
        if (view && view.zoom <= least) break
        await zoomOut.click()
        await page.waitForTimeout(120)
      }
      await page.waitForTimeout(300)
      return viewportOf(page)
    }

    // The mark is drawn about its middle, and its top edge stays where it is at 100%, inside the
    // room a block keeps below its words: however large it is drawn at a far-out zoom, it never
    // reaches the last line of a block whose words fill it, nor takes a press on that line.
    // First check at the lowest full-detail zoom (just above 55%) where the summary is shown.
    const nearFull = await zoomOutTo(0.6)
    assert(nearFull, 'the view stands at a reduced full-detail zoom')
    const wrappedFull = await marksOf(page, 'epsilon')
    assert(
      wrappedFull.summary && wrappedFull.marker && wrappedFull.marker.w > 0 && wrappedFull.marker.h > 0,
      'the block whose words fill it is drawn with its summary and its mark at reduced full detail',
    )
    assert(
      wrappedFull.summary.h / nearFull.zoom > 20,
      `the summary is drawn on more lines than one (${(wrappedFull.summary.h / nearFull.zoom).toFixed(1)} units tall)`,
    )
    const reach = (wrappedFull.marker.y - (wrappedFull.summary.y + wrappedFull.summary.h)) / nearFull.zoom
    assert(
      reach >= 3,
      `the mark's top edge stands ${reach.toFixed(1)} units clear of the last line of the summary at zoom ${nearFull.zoom.toFixed(3)} (below zero: over it)`,
    )
    // At reduced full detail (0.6), the lock chip is still shown and the counter-scaled mark must clear it.
    const nearGamma = await marksOf(page, 'Gamma')
    assert(nearGamma.marker && nearGamma.chip && nearGamma.chip.w > 0, 'the mark and lock chip are both drawn at reduced full detail')
    assert(nearGamma.marker.x + nearGamma.marker.w <= nearGamma.chip.x + 0.5, 'the scaled mark clears the lock chip at reduced full detail')
    assert(
      (nearGamma.chip.x - (nearGamma.marker.x + nearGamma.marker.w)) / nearFull.zoom >= 10,
      `the scaled mark clears the lock chip by ${((nearGamma.chip.x - (nearGamma.marker.x + nearGamma.marker.w)) / nearFull.zoom).toFixed(1)} units at zoom ${nearFull.zoom.toFixed(3)}: a step that did not grow with the scale would not`,
    )
    // Now zoom into low-detail (0.3): the summary hides by design, the mark stays drawn, and the last-line area still hits the block.
    const near = await zoomOutTo(0.3)
    assert(near, 'the view stands at a far-out zoom')
    const wrapped = await marksOf(page, 'epsilon')
    assert(
      (!wrapped.summary || wrapped.summary.h === 0) && wrapped.marker && wrapped.marker.w > 0 && wrapped.marker.h > 0,
      'at low zoom the summary hides while the mark stays drawn',
    )
    const lastLine = await page.evaluate(() => {
      const block = document.querySelector('.react-flow__node[data-id="epsilon"]')
      if (!block) return { mark: false, block: false }
      const r = block.getBoundingClientRect()
      const zoom = new DOMMatrix(getComputedStyle(document.querySelector('.react-flow__viewport')).transform).a
      const hit = document.elementFromPoint(r.right - 40 * zoom, r.bottom - 20 * zoom)
      return { mark: Boolean(hit?.closest('.opens-marker-wrap')), block: Boolean(hit && block.contains(hit)) }
    })
    assert(!lastLine.mark && lastLine.block, 'a press on the last line of the summary reaches the block, not the mark')
    said.push(`${LABEL}: on a block whose words fill it, the mark stays clear of the last line at a far-out zoom.`)

    await zoomOutTo(0.21)
    const farView = await viewportOf(page)
    assert(farView && farView.zoom <= 0.21, `the view stands at a far-out zoom (it reads ${farView?.zoom})`)
    const far = await marksOf(page, 'Gamma')
    assert(far.marker && far.marker.w > 0 && far.marker.h > 0, 'the mark is drawn on a tall locked block at a far-out zoom')
    assert(!far.chip || far.chip.w === 0, 'the lock chip hides by design at low zoom')
    assert(far.marker.w <= far.block.w * 0.4 + 1, 'the locked mark is capped by its block')
    assert(
      far.marker.x >= far.block.x - 0.5 && far.marker.x + far.marker.w <= far.block.x + far.block.w + 0.5,
      'the locked mark stays inside its block from left to right at a far-out zoom',
    )
    const loose = await marksOf(page, 'Delta')
    assert(loose.marker && loose.marker.w > 0 && loose.marker.h > 0, 'the mark is drawn on a tall unlocked block at a far-out zoom')
    assert(loose.marker.w <= loose.block.w * 0.4 + 1, 'the unlocked mark is capped by the width of its tall narrow block')
    assert(
      loose.marker.x >= loose.block.x - 0.5 && loose.marker.x + loose.marker.w <= loose.block.x + loose.block.w + 0.5,
      'the unlocked mark stays inside its block from left to right at a far-out zoom',
    )
    // The connection dot's room to press reaches further down as the zoom falls, over the mark's
    // top edge. The mark keeps the press all the same: with the pointer resting on the mark, so
    // the room is live, the mark's own top edge answers to the mark, and the diagram opens.
    const markBox = await page.locator('.react-flow__node[data-id="gamma"] .opens-marker').boundingBox()
    if (markBox) await page.mouse.move(markBox.x + markBox.width * 0.7, markBox.y + 2)
    await page.waitForTimeout(150)
    const pressed = await page.evaluate(() => {
      const mark = document.querySelector('.react-flow__node[data-id="gamma"] .opens-marker')
      if (!mark) return null
      const r = mark.getBoundingClientRect()
      const hit = document.elementFromPoint(r.left + r.width * 0.7, r.top + 2)
      if (!hit) return 'nothing'
      if (hit.closest('.opens-marker-wrap')) return 'mark'
      if (hit.closest('.block__connect')) return 'connect'
      return 'else'
    })
    assert.equal(pressed, 'mark', `a press on the top edge of the mark answers to the mark at a far-out zoom, not ${pressed}`)
    said.push(`${LABEL}: at a far-out zoom the scaled mark stays in its block, clears the lock chip, and keeps a press on its own top edge.`)
    await context.close()
  }

  // — — — The fit view of a phone: the marks leave the name standing and pressable — — —
  {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
    const page = await context.newPage()
    await page.goto(`${url}?example=orders`, { waitUntil: 'load' })
    await resumeIfLanded(page)
    await putAway(page)
    const fit = page.locator('.react-flow__controls-fitview')
    if (await fit.isVisible()) await fit.click()
    await page.waitForTimeout(600)

    const marks = await marksOf(page, 'Orders API')
    checkCount(marks)
    assert(marks.marker && marks.marker.w > 0 && marks.marker.h > 0, 'the mark is drawn at the fit view of a phone')
    // The mark is drawn no taller than its block allows, so it cannot swallow the name beside it.
    assert(marks.marker.h <= marks.block.h * 0.4 + 2, 'the mark is drawn within its block')
    const phoneLowZoom = await page.locator('.canvas[data-zoom-detail="low"]').count() > 0
    if (marks.name && marks.name.w > 0) {
      assert(apart(marks.marker, marks.name), 'the mark stands clear of the name')
    }
    if (phoneLowZoom) {
      assert(!marks.badge || marks.badge.w === 0, 'the advisory count of questions hides at the low-zoom fit view of a phone')
    } else {
      assert(
        marks.badge && marks.badge.w > 0 && marks.badge.h > 0,
        'the count of questions is drawn at the fit view of a phone',
      )
      if (marks.name && marks.name.w > 0) assert(apart(marks.badge, marks.name), 'the count of questions stands clear of the name')
    }
    if (marks.summary && marks.summary.w > 0) {
      assert(apart(marks.marker, marks.summary), 'the mark stands clear of the summary')
      if (!phoneLowZoom) assert(apart(marks.badge, marks.summary), 'the count stands clear of the summary')
      // What stands under the middle of the summary is the summary's own, as the name's is.
      const overSummary = await page.evaluate(() => {
        const block = [...document.querySelectorAll('.react-flow__node')].find((one) => one.textContent?.includes('Orders API'))
        const summary = block.querySelector('.block__summary')
        if (!summary) return null
        const r = summary.getBoundingClientRect()
        const el = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
        if (!el) return null
        const chain = []
        for (let one = el; one; one = one.parentElement) chain.push(one.className?.toString?.() ?? one.tagName)
        return chain
      })
      if (overSummary) {
        assert(!overSummary.some((className) => String(className).includes('opens-marker')), 'the middle of the summary is not a mark')
        assert(!overSummary.some((className) => String(className).includes('block__badge')), 'the middle of the summary is not the count')
      }
    }

    // What stands under the middle of the name is the name's own, not a mark's room to press.
    if (marks.name && marks.name.w > 0) {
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
    }
    said.push(`${LABEL}: at the fit view of a phone, the marks leave the name standing and pressable.`)

    // The count is the primary action: in editing on a touch pointer the connection dot's room is
    // live and reaches the count at low zoom, and a press on the middle of the count must still
    // open the review, not quick-add. Where the fit sits below 55%, zoom in to the lowest full-detail
    // zoom where advisory counts are drawn so all four corners of the count are still checked.
    const edit = page.getByRole('button', { name: 'Edit diagram' })
    if (await edit.isVisible()) await edit.click()
    if (await fit.isVisible()) await fit.click()
    await page.waitForTimeout(600)
    const viewAtFit = await viewportOf(page)
    const zoomIn = page.locator('.react-flow__controls-zoomin')
    for (let at = 0; at < 10 && (await page.locator('.canvas[data-zoom-detail="low"]').count()) > 0; at += 1) {
      if (!(await zoomIn.isVisible())) break
      await zoomIn.click()
      await page.waitForTimeout(200)
    }
    const overCount = await page.evaluate(() => {
      const block = [...document.querySelectorAll('.react-flow__node')].find((one) => one.textContent?.includes('Orders API'))
      const count = block?.querySelector('.block__badge')
      if (!count) return null
      const r = count.getBoundingClientRect()
      // One point would miss a room that only reaches one corner of the count, so all four are
      // asked, a step inside each corner.
      return [
        [r.x + 1, r.y + 1],
        [r.x + r.width - 1, r.y + 1],
        [r.x + 1, r.y + r.height - 1],
        [r.x + r.width - 1, r.y + r.height - 1],
      ].map(([x, y]) => {
        const el = document.elementFromPoint(x, y)
        if (!el) return null
        const chain = []
        for (let one = el; one; one = one.parentElement) chain.push(one.className?.toString?.() ?? one.tagName)
        return chain
      })
    })
    assert(overCount, 'something stands under the count at the fit view of a phone')
    overCount.forEach((chain, at) =>
      assert(
        chain && chain.some((className) => String(className).includes('block__badge')),
        `the count answers to itself at its corner ${at + 1} of 4, not ${chain?.[0] ?? 'nothing'}`,
      ),
    )
    said.push(`${LABEL}: in editing on a touch pointer, the count keeps every corner of its own to press.`)

    // What the view was, it stays: a reload keeps the drawing, the marks and the view. The view is
    // moved off the fit first, so a reload that reset it to the fit would not pass.
    if (await zoomIn.isVisible()) await zoomIn.click()
    await page.waitForTimeout(700)
    const nodes = await page.locator('.react-flow__node').count()
    const viewBefore = await viewportOf(page)
    assert(
      viewAtFit && viewBefore && viewBefore.zoom > viewAtFit.zoom + 0.01,
      `the view moved off the fit before the reload (fit ${viewAtFit?.zoom}, moved ${viewBefore?.zoom})`,
    )
    await page.reload({ waitUntil: 'load' })
    await page.locator('.react-flow__node').first().waitFor()
    await page.waitForTimeout(600)
    assert.equal(await page.locator('.react-flow__node').count(), nodes, 'the drawing survives a reload')
    const after = await marksOf(page, 'Orders API')
    assert(after.marker && after.marker.w > 0 && after.marker.h > 0, 'the mark is drawn after a reload')
    const viewAfter = await viewportOf(page)
    assert(viewBefore && viewAfter, 'the view can be read before and after a reload')
    assert(
      Math.abs(viewAfter.zoom - viewBefore.zoom) < 0.01,
      `the zoom survives a reload (was ${viewBefore.zoom}, now ${viewAfter.zoom})`,
    )
    assert(
      Math.abs(viewAfter.x - viewBefore.x) < 2 && Math.abs(viewAfter.y - viewBefore.y) < 2,
      `the pan survives a reload (was ${viewBefore.x}, ${viewBefore.y}; now ${viewAfter.x}, ${viewAfter.y})`,
    )
    said.push(`${LABEL}: the drawing, its marks and its view survive a reload.`)
    await context.close()
  }

  // — — — A link that crosses a block: its badge stays off the block it crosses — — —
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await context.newPage()
    // The save the scenario stands in: Service, Client app and Database in a row, the way a new
    // diagram grows them, and the link from Service to Database running through Client app. A
    // synchronous call with no timeout carries an open question, so its line carries the badge.
    const CORE = { id: 'core', version: '1.0.0' }
    const at = { w: 200, h: 64 }
    const root = {
      id: 'cross-root',
      name: 'Crossed line system',
      model: {
        version: 1,
        nodes: [
          { id: 'service', type: 'service', name: 'Service', props: {} },
          { id: 'client', type: 'client', name: 'Client app', props: {} },
          { id: 'database', type: 'database', name: 'Database', props: {} },
        ],
        edges: [{ id: 'e1', from: 'service', to: 'database', props: { call: 'sync', timeoutMs: null, retries: 0, circuitBreaker: false } }],
        layout: {
          service: { x: 0, y: 0, ...at },
          client: { x: 280, y: 0, ...at },
          database: { x: 560, y: 0, ...at },
        },
        dismissed: [],
        packs: [CORE],
        level: 'containers',
      },
      viewport: { x: 0, y: 0, zoom: 1 },
      savedAt: Date.now(),
      systemId: 'cross-sys',
      parent: null,
    }
    const saved = {
      version: 3,
      open: 'cross-root',
      prefs: { panelOpen: false, paletteOpen: false },
      diagrams: [root],
      systems: { 'cross-sys': { id: 'cross-sys', name: 'Crossed line', rootDiagramId: 'cross-root', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() } },
      lastOpenedSystemId: 'cross-sys',
    }
    await page.addInitScript(data => {
      if (!localStorage.getItem('sruja')) localStorage.setItem('sruja', JSON.stringify(data))
      localStorage.setItem('sruja:tips', 'put away')
    }, saved)
    await page.goto(url)
    await page.locator('.react-flow__node').first().waitFor()
    await putAway(page)
    await page.waitForTimeout(400)
    const crossing = await page.evaluate(() => {
      const rect = (el) => {
        const r = el.getBoundingClientRect()
        return { x: r.x, y: r.y, w: r.width, h: r.height }
      }
      const title = [...document.querySelectorAll('.block__name')].find((one) => one.textContent?.includes('Client app'))
      const badge = document.querySelector('.link__badge')
      return { title: title && rect(title), badge: badge && rect(badge) }
    })
    assert(crossing.badge, 'the crossed line carries the badge of its open question')
    assert(apart(crossing.badge, crossing.title), 'the badge of the crossed line stays off the title of the block it crosses')
    said.push(`${LABEL}: a line that crosses a block keeps its badge off the title of the block it crosses.`)
    await context.close()
  }

  // — — — Two stacked blocks' rooms to press: each keeps to its own block — — —
  {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
    const page = await context.newPage()
    // Two blocks the same width, 48 units apart, seen at half zoom on a touch: the upper one's mark
    // hangs on its bottom edge, the lower one’s count keeps its top corner. Where the rooms to
    // press swelled without bound below 100% zoom, each reached across the other's icon, and the
    // press on one icon answered to the other block's action.
    const CORE = { id: 'core', version: '1.0.0' }
    const empty = { version: 1, nodes: [], edges: [], layout: {}, dismissed: [], packs: [CORE], level: 'containers' }
    const root = {
      id: 'rooms-root',
      name: 'Rooms system',
      model: {
        version: 1,
        nodes: [
          { id: 'upper', type: 'service', name: 'Upper', props: { instances: 3, stateless: true, autoscaling: true }, opens: 'in-upper' },
          // Give lower an unconfirmed-evidence invariant so its blocking count stays visible at 0.5 zoom.
          { id: 'lower', type: 'service', name: 'Lower', props: { instances: 1 }, evidence: { timeoutMs: { origin: 'inferred', tool: 'outline import' } } },
        ],
        edges: [{ id: 'e1', from: 'upper', to: 'lower', props: { call: 'sync', timeoutMs: 3000 } }],
        layout: {
          upper: { x: 0, y: 0, w: 200, h: 64 },
          lower: { x: 0, y: 112, w: 200, h: 64 },
        },
        dismissed: [],
        packs: [CORE],
        level: 'containers',
      },
      viewport: { x: 145, y: 378, zoom: 0.5 },
      savedAt: Date.now(),
      systemId: 'rooms-sys',
      parent: null,
    }
    const inside = { ...root, id: 'in-upper', name: 'Inside upper', model: empty, parent: { diagramId: 'rooms-root', blockId: 'upper' } }
    const saved = {
      version: 3,
      open: 'rooms-root',
      prefs: { panelOpen: false, paletteOpen: false },
      diagrams: [root, inside],
      systems: { 'rooms-sys': { id: 'rooms-sys', name: 'Rooms', rootDiagramId: 'rooms-root', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() } },
      lastOpenedSystemId: 'rooms-sys',
    }
    await page.addInitScript(data => {
      if (!localStorage.getItem('sruja')) localStorage.setItem('sruja', JSON.stringify(data))
      localStorage.setItem('sruja:tips', 'put away')
    }, saved)
    await page.goto(url)
    await page.locator('.react-flow__node').first().waitFor()
    await putAway(page)
    await page.waitForTimeout(400)
    const view = await viewportOf(page)
    assert(view && Math.abs(view.zoom - 0.5) < 0.02, `the view stands at half zoom (it reads ${view?.zoom})`)
    const centres = await page.evaluate(() => {
      const rect = (el) => {
        const r = el.getBoundingClientRect()
        return { x: r.x, y: r.y, w: r.width, h: r.height }
      }
      const under = (point) => {
        if (!point) return null
        const el = document.elementFromPoint(point.x, point.y)
        if (!el) return null
        const chain = []
        for (let one = el; one; one = one.parentElement) chain.push(String(one.className ?? one.tagName))
        return chain
      }
      const middle = (box) => box && { x: box.x + box.w / 2, y: box.y + box.h / 2 }
      const nodes = [...document.querySelectorAll('.react-flow__node')]
      const upper = nodes.find((one) => one.getAttribute('data-id') === 'upper')
      const lower = nodes.find((one) => one.getAttribute('data-id') === 'lower')
      const markerBox = upper?.querySelector('.opens-marker')
      const countBox = lower?.querySelector('.block__badge')
      const marker = markerBox ? middle(rect(markerBox)) : null
      const count = countBox ? middle(rect(countBox)) : null
      return { marker, count, underMarker: under(marker), underCount: under(count) }
    })
    assert(centres.marker && centres.count, 'the upper mark and the lower count are both drawn')
    assert(
      centres.underCount?.some((className) => className.includes('block__badge')) &&
        !centres.underCount?.some((className) => className.includes('opens-marker')),
      `the count answers to its own middle, not ${centres.underCount?.[0] ?? 'nothing'}`,
    )
    assert(
      centres.underMarker?.some((className) => className.includes('opens-marker')) &&
        !centres.underMarker?.some((className) => className.includes('block__badge')),
      `the mark answers to its own middle, not ${centres.underMarker?.[0] ?? 'nothing'}`,
    )
    said.push(`${LABEL}: two stacked blocks' rooms to press keep to their own blocks at half zoom.`)
    await context.close()
  }

  // — — — A connection that leaves the bottom edge under the mark: the mark steps aside, and keeps its own press — — —
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await context.newPage()
    // A locked service that opens another diagram, with a connection to a block the same width
    // standing 48 units under it. The line leaves the bottom edge the mark hangs on, and the badge
    // of the connection’s open question hangs on the line just under that edge. At a quarter zoom
    // the mark is drawn 56 units across, and without a step aside it covers the whole badge and
    // takes its click.
    const CORE = { id: 'core', version: '1.0.0' }
    const empty = { version: 1, nodes: [], edges: [], layout: {}, dismissed: [], packs: [CORE], level: 'containers' }
    const root = {
      id: 'aside-root',
      name: 'Aside system',
      model: {
        version: 1,
        nodes: [
          { id: 'alpha', type: 'service', name: 'Alpha', props: {}, opens: 'in-alpha', locked: true },
          { id: 'below', type: 'service', name: 'Below', props: {} },
        ],
        edges: [{ id: 'e1', from: 'alpha', to: 'below', props: { call: 'sync', timeoutMs: null, retries: 0, circuitBreaker: false } }],
        layout: {
          alpha: { x: 0, y: 0, w: 140, h: 160 },
          below: { x: 0, y: 208, w: 140, h: 64 },
        },
        dismissed: [],
        packs: [CORE],
        level: 'containers',
      },
      viewport: { x: 650, y: 314, zoom: 1 },
      savedAt: Date.now(),
      systemId: 'aside-sys',
      parent: null,
    }
    const inside = { ...root, id: 'in-alpha', name: 'Inside alpha', model: empty, parent: { diagramId: 'aside-root', blockId: 'alpha' } }
    const saved = {
      version: 3,
      open: 'aside-root',
      prefs: { panelOpen: false, paletteOpen: false },
      diagrams: [root, inside],
      systems: { 'aside-sys': { id: 'aside-sys', name: 'Aside', rootDiagramId: 'aside-root', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() } },
      lastOpenedSystemId: 'aside-sys',
    }
    await page.addInitScript(data => {
      if (!localStorage.getItem('sruja')) localStorage.setItem('sruja', JSON.stringify(data))
      localStorage.setItem('sruja:tips', 'put away')
    }, saved)
    await page.goto(url)
    await page.locator('.react-flow__node').first().waitFor()
    await putAway(page)
    await page.waitForTimeout(400)
    const zoomOut = page.locator('.react-flow__controls-zoomout')
    for (let at = 0; at < 20; at += 1) {
      const now = await viewportOf(page)
      if (!now || now.zoom <= 0.72) break
      await zoomOut.click()
      await page.waitForTimeout(120)
    }
    await page.waitForTimeout(300)
    const nearAside = await viewportOf(page)
    assert(nearAside && nearAside.zoom >= 0.55, `the view stands where the link badge is shown (it reads ${nearAside?.zoom})`)

    const there = (name) =>
      page.evaluate((name) => Boolean([...document.querySelectorAll('.react-flow__node')].some((one) => one.textContent?.includes(name))), name)
    const probeAt = () =>
      page.evaluate(() => {
        const rect = (el) => {
          const r = el.getBoundingClientRect()
          return { x: r.x, y: r.y, w: r.width, h: r.height }
        }
        const alpha = [...document.querySelectorAll('.react-flow__node')].find((one) => one.getAttribute('data-id') === 'alpha')
        const marker = alpha?.querySelector('.opens-marker')
        const badge = document.querySelector('.link__badge')
        return {
          marker: marker ? rect(marker) : null,
          badge: badge ? rect(badge) : null,
          badgeDisplay: badge ? getComputedStyle(badge).display : null,
        }
      })
    const nearProbe = await probeAt()
    assert(nearProbe.marker, 'the locked block carries its mark')
    assert(nearProbe.badge && nearProbe.badge.w > 0, 'the connection that leaves under the mark carries the badge of its open question')
    const covers = (box, point) => point.x >= box.x && point.x <= box.x + box.w && point.y >= box.y && point.y <= box.y + box.h
    const badgeCenter = { x: nearProbe.badge.x + nearProbe.badge.w / 2, y: nearProbe.badge.y + nearProbe.badge.h / 2 }
    assert(
      !covers(nearProbe.marker, badgeCenter),
      `the mark's drawn size does not cover the badge (mark ${JSON.stringify(nearProbe.marker)}, badge middle ${JSON.stringify(badgeCenter)})`,
    )
    await page.mouse.click(badgeCenter.x, badgeCenter.y)
    await page.waitForTimeout(400)
    await page.keyboard.press('Escape')
    await page.waitForTimeout(200)
    assert(await there('Alpha'), 'a press where the badge hangs does not open the diagram the mark opens')

    for (let at = 0; at < 20; at += 1) {
      const now = await viewportOf(page)
      if (!now || now.zoom <= 0.251) break
      await zoomOut.click()
      await page.waitForTimeout(120)
    }
    await page.waitForTimeout(300)
    const view = await viewportOf(page)
    assert(view && view.zoom <= 0.26, `the view stands at a quarter zoom or less (it reads ${view?.zoom})`)
    const probe = await probeAt()
    assert(probe.marker, 'the locked block carries its mark at a quarter zoom')
    assert.equal(probe.badgeDisplay, 'none', 'the advisory connection badge hides at a quarter zoom')
    const markCenter = { x: probe.marker.x + probe.marker.w / 2, y: probe.marker.y + probe.marker.h / 2 }
    await page.mouse.click(markCenter.x, markCenter.y)
    await page.waitForTimeout(400)
    assert(!(await there('Alpha')), 'a press on the mark’s own middle still opens the diagram it opens')
    said.push(`${LABEL}: a connection leaving under the mark steps the mark aside, and the mark keeps its own press.`)
    await context.close()
  }

  // — — — The list of a badge's questions: up while the badge is rested on, away once the review covers the canvas — — —
  {
    /** The middle of the first badge of a kind that nothing covers. */
    const openBadge = (page, selector) =>
      page.evaluate((wanted) => {
        for (const badge of document.querySelectorAll(wanted)) {
          const r = badge.getBoundingClientRect()
          const at = { x: r.x + r.width / 2, y: r.y + r.height / 2 }
          if (badge.contains(document.elementFromPoint(at.x, at.y))) return at
        }
        return null
      }, selector)
    const kinds = ['.link__badge', 'button.block__badge']

    for (const viewport of [{ width: 390, height: 844 }, { width: 768, height: 1024 }]) {
      const at = `${viewport.width}×${viewport.height}`
      const context = await browser.newContext({ viewport, hasTouch: true, isMobile: true })
      const page = await context.newPage()
      const tip = page.locator('.question-tip')
      const panel = page.locator('#inspector-panel')
      const toggle = page.getByRole('button', { name: 'Review panel', exact: true })
      await page.goto(`${url}?example=orders`, { waitUntil: 'load' })
      await resumeIfLanded(page)
      await putAway(page)
      await page.waitForTimeout(600)
      const zoomIn = page.locator('.react-flow__controls-zoomin')
      for (let step = 0; step < 10 && (await page.locator('.canvas[data-zoom-detail="low"]').count()) > 0; step += 1) {
        if (!(await zoomIn.isVisible())) break
        await zoomIn.click()
        await page.waitForTimeout(200)
      }
      for (const kind of kinds) {
        const badge = await openBadge(page, kind)
        assert(badge, `${at}: a ${kind} can be tapped`)
        await page.touchscreen.tap(badge.x, badge.y)
        await panel.waitFor()
        await page.waitForTimeout(400)
        assert.equal(await tip.count(), 0, `${at}: a tap on a ${kind} leaves no list over the review`)
        await toggle.tap()
        await panel.waitFor({ state: 'hidden' })
        assert.equal(await tip.count(), 0, `${at}: closing the review brings no list back`)
        await toggle.tap()
        await panel.waitFor()
        assert.equal(await tip.count(), 0, `${at}: opening the review again brings no list back`)
        await toggle.tap()
        await panel.waitFor({ state: 'hidden' })
      }
      await page.reload({ waitUntil: 'load' })
      await page.locator('.react-flow__node').first().waitFor()
      assert.equal(await tip.count(), 0, `${at}: a reload brings no list back`)
      await context.close()
    }

    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
    const page = await context.newPage()
    const tip = page.locator('.question-tip')
    await page.goto(`${url}?example=orders`, { waitUntil: 'load' })
    await page.locator('.react-flow__node').first().waitFor()
    await page.waitForTimeout(600)
    for (const kind of kinds) {
      const badge = await openBadge(page, kind)
      assert(badge, `a ${kind} can be pointed at`)
      await page.mouse.move(badge.x, badge.y)
      await tip.waitFor()
      await page.mouse.click(badge.x, badge.y)
      await page.waitForTimeout(200)
      assert.equal(await tip.count(), 1, `at a desk, the list of a ${kind} stays while the pointer rests on it`)
      await page.mouse.move(2, 2)
      await page.evaluate(() => document.activeElement?.blur())
      await tip.waitFor({ state: 'detached' })
      await page.locator(kind).first().focus()
      await tip.waitFor()
      await page.keyboard.press('Enter')
      await page.locator('.finding:focus-within').first().waitFor()
      await tip.waitFor({ state: 'detached' })
    }
    said.push(`${LABEL}: a tap on a badge leaves no list over the review on a phone or a tablet, and at a desk the pointer and the keys still list its questions.`)
    await context.close()
  }

  for (const line of said) console.log(line)
  console.log(`${LABEL}: the marks and badges held — apart at a desk, in playback, and at the fit view of a phone, with the name pressable and the view kept over a reload.`)
} finally {
  await browser.close()
  server.close()
}
