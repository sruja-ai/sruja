/*
 * A smoke test of the system overview (roadmap #204, validation #209), against a build of the app:
 * that the page opens from a diagram deep in the system on a small first screen — the purpose, the
 * context, the key journeys — with everything else one tab away; that a reader walks L1 → L2 → L3 →
 * a block from the page and the browser's Back follows; that switching back to the drawing keeps
 * the drawing, the selection and the model byte for byte; that a system with no level 1 says its
 * summary is derived and traces its ways through; that the page works from the keyboard alone and
 * at the width of a phone, in the dark theme as in the light; and that an empty drawing is read
 * honestly.
 *
 * Run `npm run smoke:overview` (it builds into dist-overview first). The browser is Chromium
 * unless `SMOKE_BROWSER` names another (`npx playwright install chromium`).
 */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { chromium, firefox, webkit } from 'playwright'
import { checkOverviewSpacing } from './smoke-overview-spacing.mjs'

const DIST = resolve(fileURLToPath(new URL(process.env.SMOKE_DIST ? `../${process.env.SMOKE_DIST}` : '../dist-overview', import.meta.url)))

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

/** The model bytes of every diagram in the save, as one string, so a before and an after are compared.
    `measured` leaves the layout out: the canvas sizes a block to its marks the first time its diagram
    opens, which is the app's own doing on any open, not the overview's. */
const modelBytes = (page, { measured = true } = {}) =>
  page.evaluate((measured) => {
    const raw = localStorage.getItem('sruja')
    if (raw === null) return null
    const saved = JSON.parse(raw)
    const strip = (model) => {
      const { layout: _layout, ...rest } = model
      return measured ? model : rest
    }
    return JSON.stringify([...saved.diagrams].toSorted((first, second) => (first.id < second.id ? -1 : 1)).map((one) => strip(one.model)))
  }, measured)

/** Waits until the autosave has written, so a model read means what is on screen. */
const settled = (page) => page.waitForTimeout(1200)

/** Where the view of the drawing stands, as the canvas writes it, so a before and an after are compared. */
const viewportOf = (page) => page.evaluate(() => document.querySelector('.react-flow__viewport')?.style.transform ?? null)

// Hit the actual midpoint of each path, including any other lines drawn on top of it.
async function checkPaymentJoins(overview, press) {
  const details = overview.locator('.overview-map__details')
  for (const label of ['Take a payment', 'Payment result webhook (can arrive twice)']) {
    const line = overview.locator(`.overview-map__hit[aria-label*="${label}"]`)
    await line.evaluate(path => path.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' }))
    const point = await line.evaluate(path => {
      const middle = path.getPointAtLength(path.getTotalLength() / 2)
      const { x, y } = middle.matrixTransform(path.getScreenCTM())
      return { x, y }
    })
    await press(point.x, point.y)
    await details.scrollIntoViewIfNeeded()
    assert((await details.innerText()).includes(label), await details.innerText())
    assert(await details.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight + 1), 'the full label fits')
  }
}

await run('npx', ['playwright', 'install', BROWSER]).catch(() => {})

const { server, url } = await serve()
const browser = await engine.launch()
try {
  const said = []
  await checkOverviewSpacing(browser, url)

  // — — — The payments system, entered at a block three levels down — — —
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, hasTouch: true })
    const page = await context.newPage()
    const wrong = []
    page.on('pageerror', (error) => wrong.push(error.message))
    await page.goto(`${url}?example=payments-platform&d=pay-components&b=chargeApi`, { waitUntil: 'load' })
    await page.locator('.topbar').waitFor()
    await page.locator('.react-flow__node').first().waitFor()
    await settled(page)

    const before = await modelBytes(page)
    assert(before !== null && before.includes('chargeApi'), 'the example is kept with its Charge API')

    // The switch opens the whole page: the purpose at the head, the context, the key journeys, and
    // the other parts as tabs that say what they hold.
    await page.locator('#topbar-overview').click()
    const overview = page.locator('.ovpage')
    await overview.waitFor()
    assert.equal(await page.locator('#topbar-overview').getAttribute('aria-pressed'), 'true', 'the bar says the overview is the side on show')
    const tabs = overview.getByRole('tablist', { name: 'Parts of the overview' })
    assert.equal(await tabs.getByRole('tab', { name: 'Overview' }).getAttribute('aria-selected'), 'true', 'the first tab stands open')
    // The examples are shipped with their systems described: the head says what this one is for.
    assert((await overview.getByText("Takes a shopper's payment from a shop's checkout and sees it through to a confirmation email.", { exact: false }).count()) > 0, 'the authored purpose stands at the head')
    assert((await page.getByRole('button', { name: 'Diagram', exact: true }).count()) > 0, 'the switch names the drawing side')
    assert((await page.getByRole('button', { name: 'Overview', exact: true }).count()) > 0, 'the switch names the overview side')
    await overview.getByRole('button', { name: 'Show every participant' }).click()
    assert(await overview.getByRole('group', { name: /around Payments platform/ }).isVisible(), 'the context map is drawn, wide as the page')
    // The first glance is quiet: the joins say their words only when one is asked for.
    assert.equal(await overview.locator('.overview-map__words').count(), 0, 'no join words stand on the first glance')
    await overview.locator('.overview-map__hit').first().focus()
    assert.equal(await overview.locator('.overview-map__words').count(), 1, 'pointing at a join says its words')
    await page.keyboard.press('Tab')
    assert.equal(await overview.locator('.overview-map__hit:focus').getAttribute('aria-pressed'), 'true')
    await page.keyboard.press('Escape')
    assert.equal(await overview.locator('.overview-map__words').count(), 0)
    await page.keyboard.press('Enter')
    assert.equal(await overview.locator('.overview-map__words').count(), 1)
    await overview.locator('.overview-map__group').first().focus()
    assert(await overview.locator('.overview-map__join.is-quiet').count() > 0)
    const buttons = overview.locator('.overview-map__details button')
    // The details hold the participant's own joins, each drawn active, and the way out to its drawing where it has one.
    assert.equal(
      await buttons.count(),
      (await overview.locator('.overview-map__join.is-active').count()) + (await overview.locator('.overview-map__open').count()),
      'the details say exactly what the map holds active, with the way out beside them',
    )
    await buttons.first().press('Enter')
    assert.equal(await overview.locator('.overview-map__join.is-active').count(), 1)
    await page.keyboard.press('Escape')
    await checkPaymentJoins(overview, (x, y) => page.touchscreen.tap(x, y))
    await page.mouse.move(0, 0)
    assert((await overview.locator('.overview-map__details').innerText()).includes('can arrive twice'))
    // Tapping the empty sheet unsays the words, the way the issue asks of a tap elsewhere.
    await overview.locator('.overview-map__svg').click({ position: { x: 4, y: 4 } })
    assert.equal(await overview.locator('.overview-map__words').count(), 0, 'tapping the empty sheet unsays the words')
    const mapWords = await overview.getByRole('group', { name: /around Payments platform/ }).textContent()
    assert(mapWords.includes("Merchant's online store"), 'the intermediary stands in the authored level 1')
    await overview.getByRole('button', { name: 'Back to summary' }).click()
    await overview.locator('.ovpage__scroll').evaluate(el => { el.scrollTop = 0 })
    assert((await overview.getByText('Key journeys').count()) > 0, 'the key journeys stand on the first screen')
    const card = overview.getByRole('button', { name: /A tap to a confirmation email/ }).first()
    assert((await card.count()) > 0, 'a journey card is on the first screen, no fold in the way')
    await card.waitFor()
    // The card tells the journey to its end: its outcome is read whole, not cut off with an ellipsis.
    assert(await card.locator('.overview__card-arc').evaluate((el) => el.scrollHeight <= el.clientHeight + 1), 'the ending of the journey is read whole on its card')
    // Actual visibility, not presence: at 1440 by 768 — the reviewer's window — the purpose, the
    // tabs, the map and the first journey card stand inside the window, and the words on the map
    // are at least twelve pixels.
    await page.setViewportSize({ width: 1440, height: 768 })
    await page.waitForTimeout(400)
    const seen = await page.evaluate(() => {
      const box = (selector) => {
        const element = document.querySelector(selector)
        if (element === null) return null
        const rect = element.getBoundingClientRect()
        return { top: rect.top, bottom: rect.bottom, height: rect.height }
      }
      const words = document.querySelector('.ovpage .context-cards__card strong')
      const style = words === null ? null : getComputedStyle(words)
      return {
        head: box('.ovpage__name'),
        tabs: box('.ovpage__tabs'),
        map: box('.ovpage .context-cards'),
        card: box('.ovpage .overview__card'),
        wordSize: style === null ? 0 : Number.parseFloat(style.fontSize),
        window: window.innerHeight,
      }
    })
    assert(seen.head !== null && seen.head.top >= 0 && seen.head.bottom <= seen.window, "the name of the system is inside the window")
    assert(seen.tabs !== null && seen.tabs.bottom <= seen.window, 'the tabs are inside the window')
    assert(seen.map !== null && seen.map.top <= seen.window && seen.map.bottom > seen.map.top + 100, 'the map stands in the window with room to read')
    assert(seen.card !== null && seen.card.top < seen.window, 'a journey card is visible without a scroll')
    assert(seen.wordSize >= 12, `the words on the map are at least 12px (got ${seen.wordSize}px)`)

    // Switching back keeps everything: the drawing, the selection, the model.
    await overview.getByRole('button', { name: /Resume diagram.*Payment service, inside/ }).click()
    await overview.waitFor({ state: 'detached' })
    assert.equal(await page.locator('#topbar-overview').getAttribute('aria-pressed'), 'false', 'the bar says the drawing is back')
    assert((await page.getByText('1 selected').count()) > 0, 'the block picked before the page stays selected after it')
    await settled(page)
    const afterDismiss = await modelBytes(page)
    assert.equal(afterDismiss, before, 'opening and leaving the page writes nothing to the model')

    // Escape puts the page away the same way, and leaves what was picked: the block picked before the page is picked after it.
    await page.locator('#topbar-overview').click()
    await overview.waitFor()
    await page.keyboard.press('Escape')
    await overview.waitFor({ state: 'detached' })
    assert((await page.getByText('1 selected').count()) > 0, 'the block picked before the page stays selected after Escape puts it away')

    // A move that had not ended when the page opened is kept: the pane is dragged and the pointer is still down while
    // the page opens and closes. A drag ends only when the pointer is lifted, so nothing has reported this move and
    // nothing reports it late: there is no time in this to race.
    const pane = await page.evaluate(() => {
      const box = document.querySelector('.react-flow__pane')?.getBoundingClientRect()
      if (!box) return null
      for (let y = box.top + 40; y < box.bottom - 40; y += 24) {
        for (let x = box.left + 40; x < box.right - 40; x += 24) {
          const under = document.elementFromPoint(x, y)
          if (under !== null && under.closest('.react-flow__pane') !== null && under.closest('.react-flow__node') === null) return { x, y }
        }
      }
      return null
    })
    assert(pane !== null, 'a bare stretch of the pane was found, to drag')
    const viewBeforeTheDrag = await viewportOf(page)
    await page.mouse.move(pane.x, pane.y)
    await page.mouse.down()
    await page.mouse.move(pane.x + 70, pane.y + 50, { steps: 5 })
    await page.waitForTimeout(100)
    const viewWhileHeld = await viewportOf(page)
    assert(viewWhileHeld !== viewBeforeTheDrag, 'the drag moved the view')
    // The switch is pressed from the page itself, since the pointer's one button is held by the drag.
    await page.evaluate(() => document.querySelector('#topbar-overview')?.click())
    await overview.waitFor()
    await page.waitForTimeout(600)
    await page.keyboard.press('Escape')
    await overview.waitFor({ state: 'detached' })
    await page.locator('.react-flow__node').first().waitFor()
    await page.waitForTimeout(600)
    assert.equal(await viewportOf(page), viewWhileHeld, 'the view is where the drag left it, with the pointer still down')
    await page.mouse.up()

    // A turn of the wheel that had not settled when the page opened is kept all the same: the view is where the wheel
    // left it. The canvas library ends a wheel move some 200 ms after the last turn, and goes on to report that end
    // into a canvas that has gone, so this one could pass by timing on a fast run: the drag above is the check with
    // no time in it.
    await page.locator('#topbar-overview').focus()
    const viewBefore = await viewportOf(page)
    await page.mouse.move(700, 450)
    await page.mouse.wheel(0, 240)
    const viewAfterTheWheel = await viewportOf(page)
    assert(viewAfterTheWheel !== viewBefore, 'the wheel moved the view')
    await page.keyboard.press('Enter')
    await overview.waitFor()
    await overview.getByRole('button', { name: /Resume diagram/ }).click()
    await overview.waitFor({ state: 'detached' })
    await page.locator('.react-flow__node').first().waitFor()
    assert.equal(await viewportOf(page), viewAfterTheWheel, 'the view is where the wheel left it, though the page opened before the move had settled')

    // The tour's scenario belongs to another diagram. Exiting takes us back to the deep link.
    // Leaving fullscreen is asked for again here, and waited on with retries: the app asks on
    // stop too, and the exit can race the request that followed the tour's own navigation.
    const startAddress = page.url()
    assert.equal(await page.getByRole('button', { name: 'Take the tour' }).count(), 0)
    await page.locator('#topbar-overview').click()
    await overview.getByRole('button', { name: 'Take the tour' }).click()
    await page.getByRole('button', { name: 'Stop presenting' }).click()
    await overview.getByRole('button', { name: /Resume diagram.*Payment service, inside/ }).click()
    await page.locator('.react-flow__node.selected[data-id="chargeApi"]').waitFor()
    for (let attempt = 0; ; attempt++) {
      await page.evaluate(() => document.exitFullscreen?.().catch(() => undefined)).catch(() => undefined)
      try {
        await page.waitForFunction(() => document.fullscreenElement === null, null, { timeout: 5000 })
        break
      } catch (error) {
        if (attempt >= 2) throw error
      }
    }
    assert.equal(page.url(), startAddress)

    // Walking down: L1 → L2 → L3 → the block, from the page, with Back following behind.
    const walk = async () => {
      await page.locator('#topbar-overview').click()
      await overview.waitFor()
      await overview.getByRole('tab', { name: 'Diagrams' }).click()
    }
    await walk()
    await overview.getByRole('button', { name: /^Payments platform System context/ }).click()
    await page.locator('.react-flow__node', { hasText: "Merchant's online store" }).first().waitFor()
    assert((await page.locator('.react-flow__node').count()) >= 5, 'level 1 is on the canvas after walking down from the page')

    await walk()
    await overview.getByRole('button', { name: /^Payments platform, the containers Containers/ }).click()
    await page.locator('.react-flow__node', { hasText: 'Payment service' }).first().waitFor()

    await walk()
    await overview.getByRole('button', { name: /^Show the parts of "Payment service, inside/ }).click()
    await overview.getByRole('button', { name: /^Charge API/ }).click()
    await page.locator('.react-flow__node', { hasText: 'Charge API' }).first().waitFor()
    assert((await page.getByText('1 selected').count()) > 0, 'the block walked to is selected')

    // Back retraces the actual overview tab and each diagram that led to it.
    const backAddress = page.url()
    for (const block of ['Payment service', "Merchant's online store"]) {
      await page.goBack()
      await overview.getByRole('tabpanel', { name: 'Diagrams' }).waitFor()
      await page.goBack()
      await page.locator('.react-flow__node', { hasText: block }).first().waitFor()
    }
    assert(page.url() !== backAddress, 'Back moved through the diagrams the page opened')

    await settled(page)
    const afterWalk = await modelBytes(page, { measured: false })
    const beforeWalk = JSON.parse(before).map((one) => {
      const { layout: _layout, ...rest } = one
      return rest
    })
    assert.equal(afterWalk, JSON.stringify(beforeWalk), 'walking the system from the page writes nothing to the model beyond what any open measures')
    assert.equal(afterDismiss, before, 'the page itself wrote nothing at all')

    // The recorded journey card opens into the Flows tab with all of its beats.
    await page.locator('#topbar-overview').click()
    await overview.waitFor()
    await overview.getByRole('button', { name: /A tap to a confirmation email/ }).first().click()
    await page.locator('.react-flow__node').first().waitFor()
    await settled(page)
    const flowTab = page.getByRole('tabpanel', { name: 'Flows' })
    await flowTab.waitFor()
    const chosen = flowTab.getByRole('button', { name: /A tap to a confirmation email 16 steps/ })
    await chosen.waitFor()
    assert.equal(await chosen.getAttribute('aria-pressed'), 'true', 'the journey is the scenario chosen in the Flows tab, all 16 beats of it')

    // Stopping at a nested step must leave no child in the editor or the browser's trail.
    const origin = page.url()
    for (const exit of ['button', 'Escape']) {
      await page.locator('.canvas-play').click()
      await page.getByRole('button', { name: 'Step 9', exact: true }).click()
      await page.locator('.present__where', { hasText: 'Payment service, inside' }).waitFor()
      if (exit === 'button') await page.getByRole('button', { name: 'Stop presenting' }).click()
      else await page.keyboard.press('Escape')
      await chosen.waitFor()
      assert.equal(await page.locator('.topbar__diagram-name').innerText(), 'Payments platform')
      assert.equal(await chosen.getAttribute('aria-pressed'), 'true')
      assert.equal(page.url(), origin)
    }
    await page.goBack()
    await overview.getByRole('tabpanel', { name: 'Overview' }).waitFor()
    await page.goForward()
    await chosen.waitFor()
    await flowTab.getByRole('button', { name: 'All system journeys' }).click()
    await overview.getByRole('tabpanel', { name: /Journeys/ }).waitFor()
    await page.reload()
    await overview.getByRole('tabpanel', { name: /Journeys/ }).waitFor()


    // The operational reader's way in (#208): beside each place a question asks about stands who owns it, and the place
    // opens its own diagram picked out, with the review standing at its question.
    await page.locator('#topbar-overview').click()
    await overview.waitFor()
    await overview.getByRole('tab', { name: 'Review' }).click()
    const firstQuestion = overview.locator('.overview__question').first()
    const asked = (await firstQuestion.locator('.overview__question-ask').innerText()).trim()
    // Beside every place a question asks about stands who owns it, or that nobody does. For a connection, it is the
    // owners of its two ends.
    const owned = await overview.locator('.overview__question-target').evaluateAll((ones) =>
      ones.map((one) => ({ words: (one.textContent ?? '').replace(/\s+/g, ' ').trim(), said: one.querySelector('.overview__question-owner, .overview__participant-how') !== null })),
    )
    assert(
      owned.length > 0 && owned.every((one) => one.said),
      `beside every place a question asks about stands who owns it, or that nobody does. Not beside: ${owned.filter((one) => !one.said).map((one) => one.words).join('; ')}`,
    )
    const place = (await firstQuestion.locator('.overview__question-targets button').first().innerText()).trim()
    await firstQuestion.locator('.overview__question-targets button').first().click()
    await overview.waitFor({ state: 'detached' })
    await page.locator('.react-flow__node').first().waitFor()
    await page.waitForTimeout(300)
    const picked = await page.locator('.react-flow__node.selected').evaluateAll((nodes) => nodes.map((node) => (node.textContent ?? '').trim()))
    const connectionPicked = await page.locator('.react-flow__edge.selected').count()
    assert(picked.some((one) => one.startsWith(place)) || (place.includes('→') && connectionPicked > 0), `the very place the question asks about is picked: ${place}`)
    assert((await page.locator('[role="tabpanel"]').getByText(asked, { exact: false }).count()) > 0, 'the review stands open at its question')

    await context.close()
    said.push(`${LABEL}, 1440 by 900: from a block three levels down, the page opens on purpose, context and journey cards, walks L1→L2→L3→block with Back behind it, keeps the model byte for byte, and opens the 16-step journey into the Flows tab.`)
  }

  // — — — The page has the keys: nothing pressed on it reaches the drawing behind it — — —
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await context.newPage()
    const wrong = []
    page.on('pageerror', (error) => wrong.push(error.message))
    // What the app itself writes to the clipboard is counted, so a copy the canvas makes can be told from the
    // browser's own copying of the words a person selected on the page.
    await page.addInitScript(() => {
      window.__copied = 0
      const board = navigator.clipboard
      if (board === undefined) return
      const write = board.writeText.bind(board)
      board.writeText = (text) => {
        window.__copied += 1
        return write(text)
      }
    })
    await page.goto(`${url}?example=payments-platform&d=pay-components&b=chargeApi`, { waitUntil: 'load' })
    await page.locator('.topbar').waitFor()
    await page.locator('.react-flow__node').first().waitFor()
    await settled(page)
    const blocks = () => page.locator('.react-flow__node').count()
    assert.equal(await blocks(), 7, 'the example is open with its seven blocks')

    // A copy made on the canvas, the way a person makes one, so the tab holds a block to paste.
    await page.keyboard.press('Control+c')
    await page.waitForTimeout(200)
    const copiesMade = () => page.evaluate(() => window.__copied)
    const copiedOnTheCanvas = await copiesMade()
    // A change to undo: the picked block is removed on the canvas.
    await page.keyboard.press('Delete')
    await settled(page)
    assert.equal(await blocks(), 6, 'a block was removed on the canvas, so there is a change to undo')
    const afterTheRemoval = await modelBytes(page)
    // Another block is picked, so a copy read on the page would have a block to write.
    await page.locator('.react-flow__node', { hasText: 'Payment state machine' }).first().click()
    await page.waitForTimeout(200)
    assert.equal(await page.locator('.react-flow__node.selected').count(), 1, 'a block is picked on the canvas before the page opens')

    // Found by measurement: pressed on the page, undo and redo changed the drawing nobody could see, a paste
    // added a block to it, a letter set a box that opened the moment the page was put away, and the copy chord
    // put the canvas's picked blocks on the clipboard in place of the page's own selected words.
    await page.locator('#topbar-overview').click()
    const overview = page.locator('.ovpage')
    await overview.waitFor()
    // The focus leaves the bar's button, as it does for a reader who clicks on the page's own words.
    await page.evaluate(() => document.activeElement?.blur())
    await page.keyboard.press('Control+z')
    await settled(page)
    assert.equal(await modelBytes(page), afterTheRemoval, 'undo pressed on the page leaves the drawing behind it as it was')
    await page.keyboard.press('Control+Shift+z')
    // A paste, sent the way the browser sends one. It carries nothing itself, so what is pasted is what the tab
    // kept from the copy made on the canvas.
    await page.evaluate(() => window.dispatchEvent(new ClipboardEvent('paste')))
    await page.keyboard.press('n')
    await page.waitForTimeout(300)
    const purpose = overview.locator('p').filter({ hasText: "Takes a shopper's payment" }).first()
    await purpose.evaluate((one) => {
      const writing = document.createRange()
      writing.selectNodeContents(one)
      const chosen = window.getSelection()
      chosen.removeAllRanges()
      chosen.addRange(writing)
    })
    const copiedBefore = await copiesMade()
    await page.keyboard.press('Control+c')
    await page.waitForTimeout(300)
    const copiedAfter = await copiesMade()

    await overview.getByRole('button', { name: /Resume diagram/ }).click()
    await overview.waitFor({ state: 'detached' })
    await page.locator('.react-flow__node').first().waitFor()
    await settled(page)
    assert.equal(await blocks(), 6, `undo, redo and a paste pressed on the page leave the drawing as it was left: ${await blocks()} blocks, where 6 were`)
    assert.equal(await page.getByRole('dialog', { name: 'Add a block' }).count(), 0, 'a letter pressed on the page opens no box when the page is put away')
    assert(copiedOnTheCanvas > 0, 'the copy made on the canvas was written by the app, so the count below means something')
    assert.equal(copiedAfter, copiedBefore, 'the copy chord pressed on the page does not write the canvas\u2019s picked blocks: the browser copies the page\u2019s own words')
    assert(wrong.length === 0, `the page stayed sound: ${wrong.join(' | ')}`)
    await context.close()
    said.push(`${LABEL}, 1440 by 900: the page has the keys: undo, redo, a paste, a letter and the copy chord pressed on it leave the drawing behind it as it was.`)
  }

  // — — — The hospital system: no level 1, nothing recorded — — —
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await context.newPage()
    const wrong = []
    page.on('pageerror', (error) => wrong.push(error.message))
    await page.goto(`${url}?example=hospital-appointments`, { waitUntil: 'load' })
    await page.locator('.topbar').waitFor()
    await page.locator('.react-flow__node').first().waitFor()
    await settled(page)

    await page.locator('#topbar-overview').click()
    const overview = page.locator('.ovpage')
    await overview.waitFor()
    assert((await overview.getByText('derived from the diagrams, no level 1 drawn').count()) > 0, 'the summary says it is derived, not authored')
    assert((await overview.getByText("Lets a hospital's staff book, run and look back on patient appointments, and keeps the records behind them.", { exact: false }).count()) > 0, 'the authored purpose stands at the head')

    await overview.getByRole('tab', { name: /Journeys/ }).click()
    const journeys = await overview.locator('#overview-panel-journeys').innerText()
    assert(journeys.includes('traced, not recorded'), 'the traced ways say they are inferred')
    assert(journeys.includes('Patient mobile app'), 'the first way in is traced with the drawn name')
    assert(journeys.includes('Patient web portal'), 'the second way in is traced too')
    await overview.locator('#overview-panel-journeys').getByRole('button', { name: /Patient mobile app/ }).click()
    await overview.getByText('Open where it is drawn').first().waitFor()
    assert((await overview.getByText('Open where it is drawn').count()) >= 2, 'a traced path opens into its hops')

    // From the first screen, a derived card lands on the Journeys tab with its own hops already open.
    await overview.getByRole('tab', { name: 'Overview' }).click()
    await overview.locator('.overview__card-badge').first().waitFor()
    await overview.locator('.overview__card').nth(1).click()
    await overview.getByRole('tab', { name: /Journeys/ }).waitFor()
    const openHops = await overview.locator('#overview-panel-journeys').getByText('Open where it is drawn').count()
    assert(openHops >= 1, 'the card the reader pressed opens with its hops standing')

    // Back on the first screen, the traced ways stand as cards too, said on each to be derived.
    await overview.getByRole('tab', { name: 'Overview' }).click()
    await overview.locator('.overview__card-badge').first().waitFor()
    assert((await overview.locator('.overview__card-badge').count()) >= 2, 'derived journeys stand as cards on the first screen, badged')

    // Back on the first tab, the first glance is the compacted context: the apps folded into the
    // joins they carry, one ask away from the whole of it.
    await overview.getByRole('tab', { name: 'Overview' }).click()
    await page.waitForTimeout(300)
    assert.deepEqual(await overview.locator('.context-cards__group h4').allTextContents(), ['Who uses it', 'This system', 'What it relies on'])
    assert((await overview.getByText(/Show every participant/).count()) > 0, 'what was folded out says how much, and asks')

    // Keyboard only: open the page, put it away with Escape, and the focus comes back to the switch.
    await page.keyboard.press('Escape')
    await overview.waitFor({ state: 'detached' })
    await page.locator('#topbar-overview').focus()
    await page.keyboard.press('Enter')
    await overview.waitFor()
    await page.keyboard.press('Escape')
    await overview.waitFor({ state: 'detached' })
    const back = await page.evaluate(() => document.activeElement?.id ?? '')
    assert.equal(back, 'topbar-overview', 'the focus returns to what opened the page')

    // The dark theme draws the same page.
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.locator('#topbar-overview').click()
    await overview.waitFor()
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark', 'the app is in its dark theme')
    await overview.getByRole('button', { name: 'Show every participant' }).click()
    assert(await overview.getByRole('group', { name: /around Hospital appointments/ }).isVisible(), 'the derived map is drawn in the dark')
    await context.close()
    said.push(`${LABEL}, 1440 by 900: a system with no level 1 says its summary is derived, traces both patient ways in without inventing a purpose, opens from the keyboard and gives the focus back, and draws in the dark theme.`)
  }

  // — — — The width of a phone — — —
  {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })
    const page = await context.newPage()
    const wrong = []
    page.on('pageerror', (error) => wrong.push(error.message))
    await page.goto(`${url}?example=payments-platform`, { waitUntil: 'load' })
    await page.locator('.topbar').waitFor()
    // The example opens as the system overview on a phone (#932): the walk is where it is going already.
    await page.locator('.ovpage').waitFor()
    const overview = page.locator('.ovpage')
    await overview.waitFor()
    const clipping = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    assert(clipping <= 1, `the page holds the width of the phone (over by ${clipping}px)`)
    // The map keeps its words readable: the fit has a floor, and the sheet scrolls instead.
    const wordSize = await page.evaluate(() => {
      const words = document.querySelector('.ovpage .context-cards__card strong')
      return words === null ? 0 : Number.parseFloat(getComputedStyle(words).fontSize)
    })
    assert(wordSize >= 12, `the words on the map are at their own size on a phone (got ${wordSize}px)`)
    await overview.getByRole('button', { name: 'Show every participant' }).click()
    const picker = overview.getByRole('combobox', { name: 'Show connections for a participant' })
    await picker.selectOption({ label: "Merchant's online store" })
    const connections = overview.locator('.overview-map__details button')
    assert.equal(await connections.filter({ hasText: 'Take a payment' }).count(), 1)
    await connections.filter({ hasText: 'Payment result webhook' }).tap()
    assert((await overview.locator('.overview-map__words').innerText()).includes('can arrive twice'))
    await checkPaymentJoins(overview, (x, y) => page.touchscreen.tap(x, y))
    const details = overview.locator('.overview-map__details')
    await overview.locator('.overview-map__hit[aria-pressed=true]').blur()
    await overview.locator('.overview-map__scroll').evaluate(el => el.scrollTop = el.scrollHeight)
    assert((await details.innerText()).includes('can arrive twice'))
    // The keyboard walks the joins at the width of a phone too: asked, said, and cleared.
    await overview.locator('.overview-map__hit').first().focus()
    await page.keyboard.press('Tab')
    assert.equal(await overview.locator('.overview-map__hit:focus').getAttribute('aria-pressed'), 'true', 'the keyboard asks a join on a phone')
    assert.equal(await overview.locator('.overview-map__words').count(), 1, 'the asked join says its words on a phone')
    await page.keyboard.press('Escape')
    assert.equal(await overview.locator('.overview-map__words').count(), 0)
    await page.keyboard.press('Escape')
    await overview.waitFor({ state: 'detached' })
    await context.close()
    said.push(`${LABEL}, 375 by 812: the page holds the width of a phone, and the context map keeps its words readable by scrolling instead of shrinking.`)
  }

  // — — — The dense system at the width of a phone, where the page starts view-friendly — — —
  {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })
    const page = await context.newPage()
    const wrong = []
    page.on('pageerror', (error) => wrong.push(error.message))
    await page.goto(`${url}?example=hospital-appointments`, { waitUntil: 'load' })
    await page.locator('.topbar').waitFor()
    // The example opens as the system overview on a phone (#932): the walk is where it is going already.
    await page.locator('.ovpage').waitFor()
    const overview = page.locator('.ovpage')
    await overview.waitFor()
    assert((await overview.getByText('derived from the diagrams, no level 1 drawn').count()) > 0, 'a system with no level 1 says so at the width of a phone too')
    // The page starts view-friendly on a phone. What the system is for can still be written, in its sheet, and doing so
    // leaves that mode on. The way off the page is named for what it does: the page's button only returns to the drawing,
    // so it does not carry the name the bar gives the one button that does start editing.
    await overview.getByRole('button', { name: 'Improve this' }).tap()
    const purpose = page.getByLabel("The system's purpose, in a sentence")
    await purpose.fill('Books patients in with a doctor.')
    await purpose.press('Enter')
    await page.keyboard.press('Escape')
    await purpose.waitFor({ state: 'detached' })
    assert.equal(await overview.locator('.ovpage__purpose').innerText(), 'Books patients in with a doctor.', 'the purpose written on a phone is said')
    assert.equal(await overview.getByRole('button', { name: 'Edit diagram' }).count(), 0, 'the page does not offer to edit the drawing in view-only mode')
    assert.equal(await overview.getByRole('button', { name: /Resume diagram/ }).count(), 1, 'the way off the page is named for the return it makes, and for the diagram it returns to')
    const clipping = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    assert(clipping <= 1, `the page holds the width of the phone (over by ${clipping}px)`)
    // Every participant can be asked for by name, whatever part of the drawing the sheet shows at a time.
    const unfold = overview.getByRole('button', { name: /Show every participant/ })
    if ((await unfold.count()) > 0) await unfold.click()
    const offered = await overview
      .getByRole('combobox', { name: 'Show connections for a participant' })
      .locator('option')
      .evaluateAll((options) => options.map((option) => (option.textContent ?? '').trim()).filter((name) => name !== 'All participants'))
    const drawn = await overview.locator('.overview-map__name').evaluateAll((names) => names.map((one) => (one.textContent ?? '').trim()))
    assert.deepEqual(offered.toSorted(), drawn.toSorted(), 'every participant the drawing holds can be asked for by name')
    for (const tab of ['Journeys', 'Diagrams', 'Ownership', 'Review']) {
      await overview.locator('[role="tab"]', { hasText: tab }).click()
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      assert(over <= 1, `the ${tab} tab holds the width of the phone (over by ${over}px)`)
      const row = await overview.locator('.ovpage__tabs').evaluate((el) => {
        const [shown, on] = [el, el.querySelector('[aria-selected="true"]')].map((one) => one.getBoundingClientRect())
        return { rows: new Set([...el.children].map((one) => one.offsetTop)).size, whole: on.left >= shown.left - 1 && on.right <= shown.right + 1, gap: Math.abs(shown.bottom - on.bottom) }
      })
      assert.equal(row.rows, 1, 'the tabs stand on one row')
      assert(row.whole, `the ${tab} tab is brought into sight when it is chosen`)
      assert(row.gap < 1, `the underline of the ${tab} tab lies on the line of the row (off by ${row.gap}px)`)
    }
    // Who owns a place stands with the place, on the Review tab that is on show. The words of an owner never drop onto
    // a line of their own while the two together would go on one, where they run into the next place and read as its.
    // The lines are counted over the writing itself: the box of a place holds a button taller than a line.
    const parted = await overview.locator('.overview__question-target').evaluateAll((ones) =>
      ones
        .filter((one) => one.querySelector('.overview__question-owner, .overview__participant-how') !== null)
        .map((one) => {
          // The writing alone, text node by text node: the box of the button among them is taller than a line.
          const writing = document.createRange()
          const texts = document.createTreeWalker(one, NodeFilter.SHOW_TEXT)
          let lines = 0
          let last = -Infinity
          while (texts.nextNode()) {
            writing.selectNodeContents(texts.currentNode)
            for (const rect of writing.getClientRects()) {
              if (rect.width <= 1) continue
              if (rect.top - last > 8) lines += 1
              last = rect.top
            }
          }
          return {
            words: (one.textContent ?? '').replace(/\s+/g, ' ').trim(),
            width: Math.round(one.getBoundingClientRect().width),
            room: (one.closest('.overview__question-body') ?? one.parentElement).clientWidth,
            lines,
          }
        })
        .filter((one) => one.lines > 1 && one.width < one.room - 1)
        .map((one) => `${one.words} (${one.width} of ${one.room}px, ${one.lines} lines)`),
    )
    assert.deepEqual(parted, [], `a place and who owns it stand on one line wherever the two together fit: ${parted.join('; ')}`)
    // Escape returns the focus to what opened the page, at the width of a phone too.
    await page.keyboard.press('Escape')
    await overview.waitFor({ state: 'detached' })
    assert.equal(await page.evaluate(() => document.activeElement?.id ?? ''), 'topbar-overview', 'the focus returns to what opened the page')
    assert.equal(await page.locator('.canvas--viewing').count(), 1, 'writing the purpose leaves view-only mode on')
    assert(wrong.length === 0, `the page stayed sound: ${wrong.join(' | ')}`)
    await context.close()
    said.push(`${LABEL}, 375 by 812: the dense system holds the width of a phone, starts view-friendly with its way back named for what it does, offers every participant by name, and keeps each place of the Review tab on a line with who owns it.`)
  }

  // — — — Many detours, one channel: every join keeps points the reader can really tap — — —
  {
    // The repro from the reviews, kept as a real system: a system joined to five outside
    // systems, four of which join each other besides, so four detours bend round one column.
    // The seed is built from a kept save and set before the app boots, so no live page's
    // autosave can write over it.
    const builder = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const buildPage = await builder.newPage()
    await buildPage.goto(`${url}?example=payments-platform`, { waitUntil: 'load' })
    await buildPage.locator('.topbar').waitFor()
    await buildPage.locator('.react-flow__node').first().waitFor()
    await settled(buildPage)
    const base = JSON.parse(await buildPage.evaluate(() => localStorage.getItem('sruja')))
    await builder.close()

    const top = base.diagrams.find((one) => one.model.level === 'system-context')
    const system = JSON.parse(JSON.stringify(Object.values(base.systems).find((one) => one.id === top.systemId) ?? Object.values(base.systems)[0]))
    const seed = JSON.parse(JSON.stringify(top))
    seed.id = 'detours'
    seed.name = 'Detours'
    seed.model.layout = {}
    const shape = (type) => JSON.parse(JSON.stringify(top.model.nodes.find((one) => one.type === type)))
    // The five stand as people, the leftmost column, so the fallback detour bends round the
    // drawing's own left edge — the case that ran past the sheet's first pixel.
    seed.model.nodes = [
      { ...shape('softwareSystem'), id: 's', name: 'S' },
      ...['a', 'b', 'c', 'd', 'e'].map((id) => ({ ...shape('user'), id, name: id.toUpperCase() })),
    ]
    const edge = JSON.parse(JSON.stringify(top.model.edges[0]))
    seed.model.edges = [
      ['s', 'a'], ['s', 'b'], ['s', 'c'], ['s', 'd'], ['s', 'e'],
      ['b', 'd'], ['d', 'b'], ['e', 'b'], ['d', 'a'],
    ].map(([from, to], at) => ({ ...edge, id: `x${at}`, from, to, props: {} }))
    system.name = 'Detours'
    system.rootDiagramId = 'detours'
    system.lastOpenedDiagramId = 'detours'
    const kept = { ...base, diagrams: [seed], systems: { [system.id]: system }, lastOpenedSystemId: system.id, open: 'detours' }

    const context = await browser.newContext({ viewport: { width: 1440, height: 2200 } })
    await context.addInitScript((record) => {
      if (localStorage.getItem('sruja-detours-seeded') === null) {
        localStorage.setItem('sruja', JSON.stringify(record))
        localStorage.setItem('sruja-detours-seeded', '1')
      }
    }, kept)
    const page = await context.newPage()
    const wrong = []
    page.on('pageerror', (error) => wrong.push(error.message))
    await page.goto(`${url}?diagram=detours`, { waitUntil: 'load' })
    await page.locator('.topbar').waitFor()
    await page.locator('.react-flow__node').first().waitFor()
    await page.locator('#topbar-overview').click()
    const overview = page.locator('.ovpage')
    await overview.waitFor()
    await overview.getByRole('button', { name: 'Show every participant' }).click()
    const map = overview.getByRole('group', { name: /around Detours/ })
    await map.waitFor()
    // Shrink the drawing to a size the sheet holds all of, so every point of it can be tapped.
    await overview.getByRole('button', { name: 'Zoom out of the context' }).click()
    await overview.getByRole('button', { name: 'Zoom out of the context' }).click()
    const counts = await page.evaluate(() => {
      const hits = [...document.querySelectorAll('.ovpage .overview-map__hit')]
      return hits.map((path) => {
        const total = path.getTotalLength()
        let own = 0
        let samples = 0
        for (let at = 0; at <= total; at += 2) {
          const point = path.getPointAtLength(at).matrixTransform(path.getScreenCTM())
          samples++
          if (document.elementFromPoint(point.x, point.y) === path) own++
        }
        return { said: path.getAttribute('aria-label'), own, samples }
      })
    })
    assert.equal(counts.length, 9, 'the repro drawing holds its nine joins')
    for (const one of counts) assert(one.own >= 10, `${one.said} keeps ${one.own} of ${one.samples} points where a tap lands on it alone`)
    assert(wrong.length === 0, `the page stayed sound: ${wrong.join(' | ')}`)
    await context.close()
    said.push(`${LABEL}, 1440 by 2200: four detours round one column and every join keeps points of its own, held by elementFromPoint over the real hit targets.`)
  }

  // — — — A block with named views: the card is the menu, the inside first — — —
  {
    // The seed rides on the payments example: the platform block already opens the containers, and a
    // named view hangs beside it, named in the block's views (roadmap #199). Built from a kept save
    // and set before the app boots, so no live autosave writes over it.
    const builder = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const buildPage = await builder.newPage()
    await buildPage.goto(`${url}?example=payments-platform`, { waitUntil: 'load' })
    await buildPage.locator('.topbar').waitFor()
    await buildPage.locator('.react-flow__node').first().waitFor()
    await settled(buildPage)
    const base = JSON.parse(await buildPage.evaluate(() => localStorage.getItem('sruja')))
    await builder.close()
    // Adopting an example gives its diagrams new ids, so the root is found by its level and the
    // containers by the id the platform block's opens names.
    const top = base.diagrams.find((one) => one.model.level === 'system-context')
    const platform = top.model.nodes.find((one) => one.id === 'platform')
    const containers = base.diagrams.find((one) => one.id === platform.opens)
    const view = JSON.parse(JSON.stringify(containers))
    view.id = 'deployed-view'
    view.name = 'Payment platform, deployed'
    // A shared view: it hangs from the merchant store, its structural way, while the platform block
    // names it in its views — opened from there, the way back is the opener, not the structure.
    view.parent = { diagramId: top.id, blockId: 'merchantStore' }
    view.savedAt = Date.now()
    top.model.nodes = top.model.nodes.map((one) =>
      one.id === 'platform' ? { ...one, views: [{ label: 'Deployment', diagram: 'deployed-view' }] } : one,
    )
    const kept = { ...base, diagrams: [...base.diagrams, view], open: top.id }
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    await context.addInitScript((record) => {
      localStorage.setItem('sruja', JSON.stringify(record))
      localStorage.setItem('sruja:tips', 'put away')
    }, kept)
    const page = await context.newPage()
    const wrong = []
    page.on('pageerror', (error) => wrong.push(error.message))
    await page.goto(url, { waitUntil: 'load' })
    await page.locator('.topbar').waitFor()
    await page.locator('.react-flow__node').first().waitFor()
    await settled(page)

    // The rest on the marker shows the card as the menu: the inside first, then the named view.
    const marker = page.locator('.react-flow__node', { hasText: 'Payments platform' }).first().locator('.opens-marker')
    await marker.hover()
    const card = page.locator('.peek-card')
    await card.waitFor({ timeout: 6000 })
    const cardWords = (await card.innerText()).replace(/\s+/g, ' ')
    assert(cardWords.includes('Payments platform, the containers') && cardWords.includes('Deployment'), `the card names the inside and the view: ${cardWords.slice(0, 200)}`)
    assert(cardWords.indexOf('Payments platform, the containers') < cardWords.indexOf('Deployment'), 'the inside is offered first')
    // A view whose diagram is not kept is not offered; the seeds carry none. A mouse crosses the gap
    // under the mark onto the card and presses the view's button there, on the bridge that keeps the
    // card standing on the way.
    const viewButton = card.locator('.peek-card__go', { hasText: 'Deployment' })
    const box = await viewButton.boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y - 14, { steps: 4 })
    await page.waitForTimeout(250)
    assert((await card.count()) === 1, 'the card stands while the mouse crosses the gap under the mark')
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 })
    await page.waitForTimeout(250)
    assert((await card.count()) === 1, 'the card stands with the mouse on the button of the view')
    // The keys reach the menu too: the card takes the focus as it opens, and Tab walks from it to the
    // view's button.
    await page.keyboard.press('Tab')
    await page.keyboard.press('Tab')
    assert((await page.evaluate(() => document.activeElement?.classList.contains('peek-card__go'))) === true, 'the keys reach the button of the view on the card')
    await viewButton.click()
    await card.waitFor({ state: 'detached' })
    await page.locator('.react-flow__node').first().waitFor()
    await settled(page)
    assert((await page.locator('.topbar__diagram-name').innerText()).includes('deployed'), `the view opened: the bar says where the visitor is`)
    // The way back through the block is on the trail, as going into the inside wrote it.
    const crumbs = await page.locator('.topbar__crumb').evaluateAll((ones) => ones.map((one) => one.getAttribute('title') ?? one.textContent))
    assert(crumbs.some((one) => (one ?? '').includes('Payments platform')), `the way back stands above the view: ${JSON.stringify(crumbs)}`)
    // Up goes home by the tree, as it does from the inside.
    await page.keyboard.press('Alt+ArrowUp')
    await settled(page)
    assert((await page.locator('.topbar__diagram-name').innerText()).includes('Payments platform'), 'up from the view comes home')
    // And the block it was opened from is the one picked, though the view's own structure hangs it
    // from another: the visit is the way.
    assert(
      (await page.locator('.react-flow__node.selected', { hasText: 'Payments platform' }).count()) === 1,
      'up picks the block the view was opened from, not the one its structure hangs it from',
    )
    assert((await page.locator('.react-flow__node', { hasText: 'Payments platform' }).count()) > 0, 'the root is on the canvas again')

    assert(wrong.length === 0, `the page stayed sound: ${wrong.join(' | ')}`)
    await context.close()
    said.push(`${LABEL}, 1440 by 900: a block with named views opens its card as the menu, the inside first, and the view goes in with the way back behind it.`)
  }


  // — — — An empty drawing — — —
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await context.newPage()
    await page.goto(url, { waitUntil: 'load' })
    await page.locator('.topbar').waitFor()
    // The first visit offers an example; the empty case is read with none loaded.
    await page.evaluate(() => localStorage.clear())
    await page.reload({ waitUntil: 'load' })
    await page.locator('.topbar').waitFor()
    await page.locator('#topbar-overview').click()
    const overview = page.locator('.ovpage')
    await overview.waitFor()
    const words = await overview.innerText()
    assert(words.includes('Nothing is drawn yet.') || words.includes('No people, apps or outside systems are drawn yet.'), 'an empty drawing is read honestly')
    await context.close()
    said.push(`${LABEL}: an empty drawing is read honestly, with nothing invented.`)
  }

  for (const line of said) console.log(line)
  console.log(`${LABEL}: the overview held — the first screen of purpose, context and journey cards, the walk down, the byte-for-byte model, the derived summary, the keyboard, the phone and the dark.`)
} finally {
  await browser.close()
  server.close()
  await rm(DIST, { recursive: true, force: true }).catch(() => {})
}
