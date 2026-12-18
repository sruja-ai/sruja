/*
 * A smoke test of the system overview (roadmap #204, validation #209), against a build of the app:
 * that the sheet opens on a small first screen from a diagram deep in the system; that the context
 * map is drawn and the rest of the parts wait behind folds that say what they hold; that a reader
 * walks L1 → L2 → L3 → a block from the sheet and the browser's Back follows; that dismissal keeps
 * the drawing, the selection and the model byte for byte; that a system with no level 1 says its
 * summary is derived and traces its ways through; that the sheet works from the keyboard alone and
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
      response.writeHead(200, { 'Content-Type': TYPES.get(extname(file)) ?? 'application/octet-stream' })
      response.end(await readFile(file))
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

await run('npx', ['playwright', 'install', BROWSER]).catch(() => {})

const { server, url } = await serve()
const browser = await engine.launch()
try {
  const said = []

  // — — — The payments system, entered at a block three levels down — — —
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await context.newPage()
    const wrong = []
    page.on('pageerror', (error) => wrong.push(error.message))
    await page.goto(`${url}?example=payments-platform&d=pay-components&b=chargeApi`, { waitUntil: 'load' })
    await page.locator('.topbar').waitFor()
    await page.locator('.react-flow__node').first().waitFor()
    await settled(page)

    const before = await modelBytes(page)
    assert(before !== null && before.includes('chargeApi'), 'the example is kept with its Charge API')

    // The sheet opens on a small first screen: the context open, the rest waiting as one line each.
    await page.getByRole('button', { name: 'System overview', exact: true }).click()
    const sheet = page.getByRole('dialog', { name: 'System overview', exact: true })
    await sheet.waitFor()
    assert.equal(await sheet.getByRole('button', { name: 'Where it sits' }).getAttribute('aria-expanded'), 'true', 'the context stands open')
    for (const name of ['How it works', 'Who owns it, and what deserves a look', /Diagrams, from the whole system to its parts/]) {
      const row = sheet.getByRole('button', { name }).first()
      assert.equal(await row.getAttribute('aria-expanded'), 'false', `${name} waits folded`)
    }
    assert(await sheet.getByRole('img', { name: /around Payments platform/ }).isVisible(), 'the context map is drawn')
    const mapWords = await sheet.getByRole('img', { name: /around Payments platform/ }).textContent()
    assert(mapWords.includes("Merchant's online store"), 'the intermediary stands in the authored level 1')

    // Dismissal keeps everything: the drawing, the selection, the model.
    await page.keyboard.press('Escape')
    await sheet.waitFor({ state: 'detached' })
    assert((await page.getByText('1 selected').count()) > 0, 'the block picked before the sheet stays selected after it')
    await settled(page)
    const afterDismiss = await modelBytes(page)
    assert.equal(afterDismiss, before, 'opening and dismissing the sheet writes nothing to the model')

    // Walking down: L1 → L2 → L3 → the block, from the sheet, with Back following behind.
    await page.getByRole('button', { name: 'System overview', exact: true }).click()
    await sheet.waitFor()
    const diagrams = sheet.getByRole('button', { name: /Diagrams, from the whole system to its parts/ })
    await diagrams.click()
    await sheet.getByRole('button', { name: /^Payments platform System context/ }).click()
    await page.locator('.react-flow__node', { hasText: "Merchant's online store" }).first().waitFor()
    assert((await page.locator('.react-flow__node').count()) >= 5, 'level 1 is on the canvas after walking down from the sheet')

    await page.getByRole('button', { name: 'System overview', exact: true }).click()
    await sheet.waitFor()
    await diagrams.click()
    await sheet.getByRole('button', { name: /^Payments platform, the containers Containers/ }).click()
    await page.locator('.react-flow__node', { hasText: 'Payment service' }).first().waitFor()

    await page.getByRole('button', { name: 'System overview', exact: true }).click()
    await sheet.waitFor()
    await diagrams.click()
    await sheet.getByRole('button', { name: /^Show the parts of "Payment service, inside/ }).click()
    await sheet.getByRole('button', { name: /^Charge API/ }).click()
    await page.locator('.react-flow__node', { hasText: 'Charge API' }).first().waitFor()
    assert((await page.getByText('1 selected').count()) > 0, 'the block walked to is selected')

    // Back walks the diagrams visited, without a duplicate for putting the sheet away.
    const backAddress = page.url()
    await page.goBack()
    await page.locator('.react-flow__node', { hasText: 'Payment service' }).first().waitFor()
    await page.goBack()
    await page.locator('.react-flow__node', { hasText: "Merchant's online store" }).first().waitFor()
    assert(page.url() !== backAddress, 'Back moved through the diagrams the sheet opened')

    await settled(page)
    const afterWalk = await modelBytes(page, { measured: false })
    const beforeWalk = JSON.parse(before).map((one) => {
      const { layout: _layout, ...rest } = one
      return rest
    })
    assert.equal(afterWalk, JSON.stringify(beforeWalk), 'walking the system from the sheet writes nothing to the model beyond what any open measures')
    assert.equal(afterDismiss, before, 'the sheet itself wrote nothing at all')

    // The recorded journey opens into the Flows tab with all of its beats.
    await page.getByRole('button', { name: 'System overview', exact: true }).click()
    await sheet.waitFor()
    await sheet.getByRole('button', { name: /How it works/ }).click()
    const journey = sheet.getByRole('button', { name: /A tap to a confirmation email/ }).first()
    await journey.click()
    await page.locator('.react-flow__node').first().waitFor()
    await settled(page)
    const flowTab = page.getByRole('tabpanel', { name: 'Flows' })
    await flowTab.waitFor()
    const chosen = flowTab.getByRole('button', { name: /A tap to a confirmation email 16 steps/ })
    await chosen.waitFor()
    assert.equal(await chosen.getAttribute('aria-pressed'), 'true', 'the journey is the scenario chosen in the Flows tab, all 16 beats of it')

    await context.close()
    said.push(`${LABEL}, 1440 by 900: from a block three levels down, the sheet opens small, walks L1→L2→L3→block with Back behind it, keeps the model byte for byte, and opens the 16-step journey into the Flows tab.`)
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

    await page.getByRole('button', { name: 'System overview', exact: true }).click()
    const sheet = page.getByRole('dialog', { name: 'System overview', exact: true })
    await sheet.waitFor()
    assert.equal(await sheet.getByRole('button', { name: 'Where it sits' }).getAttribute('aria-expanded'), 'true', 'the derived context stands open')
    assert((await sheet.getByText('No system context is drawn.').count()) > 0, 'the summary says it is derived, not authored')
    assert((await sheet.getByText('The purpose is not written down yet.').count()) > 0, 'no purpose is invented from notes or counts')

    await sheet.getByRole('button', { name: /How it works/ }).click()
    const journeys = await sheet.locator('#overview-journeys-body').innerText()
    assert(journeys.includes('traced, not recorded'), 'the traced ways say they are inferred')
    assert(journeys.includes('Patient mobile app'), 'the first way in is traced with the drawn name')
    assert(journeys.includes('Patient web portal'), 'the second way in is traced too')
    await sheet.locator('#overview-journeys-body').getByRole('button', { name: /Patient mobile app/ }).click()
    await sheet.locator('#overview-journeys-body').getByText('Open where it is drawn').first().waitFor()
    assert((await sheet.getByText('Open where it is drawn').count()) >= 2, 'a traced path opens into its hops')

    // Keyboard only: open the sheet, walk to a fold, put it away, and the focus comes back.
    await page.keyboard.press('Escape')
    await sheet.waitFor({ state: 'detached' })
    await page.getByRole('button', { name: 'System overview', exact: true }).focus()
    await page.keyboard.press('Enter')
    await sheet.waitFor()
    await page.keyboard.press('Escape')
    await sheet.waitFor({ state: 'detached' })
    const back = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? '')
    assert.equal(back, 'System overview', 'the focus returns to what opened the sheet')

    // The dark theme draws the same sheet.
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.getByRole('button', { name: 'System overview', exact: true }).click()
    await sheet.waitFor()
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark', 'the app is in its dark theme')
    assert(await sheet.getByRole('img', { name: /around Hospital appointments/ }).isVisible(), 'the derived map is drawn in the dark')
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
    await page.locator('.react-flow__node').first().waitFor()
    await page.getByRole('button', { name: 'System overview', exact: true }).click()
    const sheet = page.getByRole('dialog', { name: 'System overview', exact: true })
    await sheet.waitFor()
    const clipping = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    assert(clipping <= 1, `the sheet holds the width of the phone (over by ${clipping}px)`)
    await page.keyboard.press('Escape')
    await sheet.waitFor({ state: 'detached' })
    await context.close()
    said.push(`${LABEL}, 375 by 812: the sheet holds the width of a phone and no more.`)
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
    await page.getByRole('button', { name: 'System overview', exact: true }).click()
    const sheet = page.getByRole('dialog', { name: 'System overview', exact: true })
    await sheet.waitFor()
    const words = await sheet.innerText()
    assert(words.includes('Nothing is drawn yet.') || words.includes('No people, apps or outside systems are drawn yet.'), 'an empty drawing is read honestly')
    await context.close()
    said.push(`${LABEL}: an empty drawing is read honestly, with nothing invented.`)
  }

  for (const line of said) console.log(line)
  console.log(`${LABEL}: the overview held — the small first screen, the walk down, the byte-for-byte model, the derived summary, the keyboard, the phone and the dark.`)
} finally {
  await browser.close()
  server.close()
  await rm(DIST, { recursive: true, force: true }).catch(() => {})
}
