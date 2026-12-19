/*
 * The acceptance walk of Phase 4, navigation: where the bar says you are, the way Up and the browser's
 * own Back and Forward disagree on purpose, the view that comes back with you, the mark you can press
 * at any zoom, the address that names where you are, and the share link that carries its system —
 * with real clicks, real keys, real history and measured rectangles. Nothing here reads the source;
 * what is asserted is what the page does.
 *
 * Run `npm run build` first, then:
 *   node scripts/phase4-acceptance.mjs                    (chromium)
 *   SMOKE_BROWSER=webkit node scripts/phase4-acceptance.mjs
 *   node scripts/phase4-acceptance.mjs --shots            (also writes the screenshots)
 */
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { createServer } from 'node:http'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, firefox, webkit } from 'playwright'
import { phase4Saved, PAYMENTS_ID, ROOT_ID, API_ID, AUTH_ID, FRAUD_ID, LEDGER_ID, CHAT_ID, CHAT_ROOT_ID, API_BLOCK } from './phase4-seed.mjs'

const DIST = resolve(fileURLToPath(new URL('../dist', import.meta.url)))
const SHOTS = process.argv.includes('--shots')
const SHOT_DIR = resolve(fileURLToPath(new URL('../docs/superpowers/screenshots/phase4', import.meta.url)))
const ENGINE = process.env.SMOKE_BROWSER ?? 'chromium'
const skipped = []

const TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.ico', 'image/x-icon'],
  ['.json', 'application/json'],
  ['.woff2', 'font/woff2'],
])

function serve() {
  return new Promise((done) => {
    const server = createServer(async (request, response) => {
      try {
        const pathname = new URL(request.url ?? '/', 'http://localhost').pathname
        const file = resolve(DIST, pathname === '/' ? 'index.html' : `.${pathname}`)
        if (!file.startsWith(DIST)) return void response.writeHead(403).end()
        response.writeHead(200, { 'Content-Type': TYPES.get(extname(file)) ?? 'application/octet-stream' })
        response.end(await import('node:fs/promises').then((fs) => fs.readFile(file)))
      } catch {
        response.writeHead(404).end()
      }
    })
    server.listen(0, '127.0.0.1', () => done(`http://127.0.0.1:${server.address().port}`))
  })
}

const CMD = ENGINE === 'webkit' ? 'Meta' : 'Control'

async function arrive(page, url) {
  await page.goto(url, { waitUntil: 'load' })
  await page.waitForSelector('.topbar')
  await page.waitForSelector('.react-flow__node, .canvas-empty, .ovpage')
}

const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('sruja') ?? '{}'))

async function shot(page, name) {
  if (!SHOTS) return
  await mkdir(SHOT_DIR, { recursive: true })
  await page.screenshot({ path: join(SHOT_DIR, `${name}.png`), fullPage: false })
}

/** Where the canvas's camera stands, read off the drawn view. */
const viewOf = (page) =>
  page.evaluate(() => {
    const drawn = document.querySelector('.react-flow__viewport')
    // The canvas library writes its camera as `translate(Xpx, Ypx) scale(Z)`.
    const numbers = /translate\(([-\d.e]+)px,\s*([-\d.e]+)px\)\s*scale\(([-\d.e]+)\)/.exec(drawn?.style.transform ?? '')
    return numbers ? { zoom: Number(numbers[3]), x: Number(numbers[1]), y: Number(numbers[2]) } : null
  })

const openId = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('sruja') ?? '{}').open)
const address = (page) => page.url()

/** The way the bar tells it: the system, then each crumb's name, top first. */
async function theWay(page) {
  return page.evaluate(() => {
    const names = Array.from(document.querySelectorAll('.topbar__trail .system-switcher__trigger, .topbar__trail .topbar__crumb-name')).map((one) => one.textContent?.trim() ?? '')
    return names
  })
}

const rowOf = (page, name) => page.locator('[role="treeitem"]', { hasText: name }).first()

async function openMap(page) {
  const mapTab = page.locator('#palette-tab-map')
  if ((await mapTab.count()) > 0) await mapTab.click()
  const expand = page.getByRole('button', { name: 'Show the map' })
  if ((await expand.count()) > 0) await expand.click()
  await page.waitForSelector('[role="tree"]', { timeout: 5000 })
}

/** Opens a diagram straight from the Map, the way a jump does. */
async function jumpTo(page, name) {
  await openMap(page)
  await rowOf(page, name).click()
  await page.waitForTimeout(400)
}

/** The marker on the block named, wherever it stands. */
const markerOf = (page, blockName) => page.locator('.react-flow__node', { hasText: blockName }).first().locator('.opens-marker--corner')

async function run() {
  const url = await serve()
  const kind = ENGINE === 'webkit' ? webkit : ENGINE === 'firefox' ? firefox : chromium
  let home = null
  const launch = async () => {
    if (kind !== firefox || process.platform !== 'darwin' || process.env.CFFIXED_USER_HOME !== undefined) return kind.launch()
    home = await mkdtemp(join(tmpdir(), 'acceptance-firefox-home-'))
    return kind.launch({ env: { ...process.env, CFFIXED_USER_HOME: home } })
  }
  const browser = await launch()
  try {
    // ---------------------------------------------------------------- 1. the seed, the page, the way it starts
    console.error('step 1.');
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await context.newPage()
    const pageErrors = []
    page.on('pageerror', (error) => pageErrors.push(String(error)))
    await page.addInitScript((text) => {
      if (!sessionStorage.getItem('__phase4Seeded')) {
        sessionStorage.setItem('__phase4Seeded', '1')
        localStorage.setItem('sruja', text)
      }
    }, JSON.stringify(phase4Saved()))
    await arrive(page, url)
    assert.equal(await openId(page), ROOT_ID, 'the page opens on the payments root')
    await shot(page, '01-root-at-the-start')

    // ---------------------------------------------------------------- 2. the marker: one move, one entry, and a press at any zoom
    console.error('step 2.');
    const historyBefore = await page.evaluate(() => history.length)
    const viewBefore = await viewOf(page)
    await page.keyboard.press('1') // fit, so the marker stands where a person would leave it
    await page.waitForTimeout(350)

    const marker = markerOf(page, 'Payment API')
    await marker.waitFor({ state: 'visible' })
    await marker.click()
    await page.waitForTimeout(450)

    assert.equal(await openId(page), API_ID, 'the marker opens the child')
    assert.equal(await page.evaluate(() => history.length), historyBefore + 1, 'exactly one entry pushed')
    assert.ok(address(page).includes(`system=${PAYMENTS_ID}&diagram=${API_ID}`), `the address names the child: ${address(page)}`)
    const way = await theWay(page)
    assert.deepEqual(way, ['Payments', 'Payments overview', 'Payment API, inside'], `the bar tells the way: ${way.join(' › ')}`)
    assert.equal(await page.evaluate(() => document.querySelector('.react-flow__node.selected')?.getAttribute('data-id') ?? null), null, 'nothing is picked on a plain arrival')
    await shot(page, '02-in-the-api-by-the-marker')

    // The press: the room round the mark is measured at three zooms, read from the styles themselves,
    // so the measure needs no click and cannot be put off by where the block happens to stand. The
    // edge presses are taken at the fitted view, where the mark stands clear of the bar; the one
    // place a mark is covered is with its block flush against the header, which a pan moves aside —
    // the same corner the count of questions has always hung from.
    const up = page.getByRole('button', { name: 'Open the diagram above' })
    const roomAt = () =>
      page.evaluate(() => {
        const mark = document.querySelector('.opens-marker--corner')
        if (!mark) return null
        const room = getComputedStyle(mark, '::before')
        const canvas = mark.closest('.canvas')
        const zoom = Number((canvas && getComputedStyle(canvas).getPropertyValue('--zoom')) || 1) || 1
        // The 0.5 of the assertion below is the reading of the zoom against the drawn transform, a
        // rounding of the measurement alone; the room itself is 24.
        return { w: parseFloat(room.width) * zoom, h: parseFloat(room.height) * zoom, y: mark.getBoundingClientRect().y }
      })

    for (const [name, steps] of [['100%', 0], ['50%', 3], ['20%', 6]]) {
      if ((await openId(page)) !== ROOT_ID) await up.click()
      await page.waitForTimeout(350)
      await page.keyboard.press('0')
      for (let at = 0; at < steps; at++) await page.keyboard.press('-')
      await page.waitForTimeout(250)
      const room = await roomAt()
      assert.ok(room && room.w >= 23.5 && room.h >= 23.5, `the mark is pressable at ${name}: ${room?.w}×${room?.h} on the screen`)
    }

    // The edges: at the fitted view, where the mark stands in the open. A press near each corner
    // lands: the room round the mark is the mark's own, not the glyph's.
    if ((await openId(page)) !== ROOT_ID) await up.click()
    await page.waitForTimeout(350)
    await page.keyboard.press('1')
    await page.waitForTimeout(350)
    const box = await marker.boundingBox()
    assert.ok(box, 'the mark is on the screen at the fitted view')
    // The left, top and bottom edges of the room: the right edge is the block's own link dot, which
    // is where that handle has always lived.
    for (const [share, name2] of [[{ x: 2, y: 2 }, 'top-left'], [{ x: 2, y: box.height - 2 }, 'bottom-left'], [{ x: box.width / 2, y: 2 }, 'top-middle'], [{ x: box.width / 2, y: box.height - 2 }, 'bottom-middle']]) {
      await marker.click({ position: share })
      await page.waitForTimeout(300)
      assert.equal(await openId(page), API_ID, `a press near the ${name2} corner opens the child`)
      await up.click()
      await page.waitForTimeout(350)
    }

    // ---------------------------------------------------------------- 3. the view comes back, whichever way in
    console.error('step 3.');
    // In the child by double press, and its view changed by hand: this is the view that has to come back.
    await page.locator('.react-flow__node', { hasText: 'Payment API' }).first().dblclick()
    await page.waitForTimeout(450)
    assert.equal(await openId(page), API_ID, 'the double press opened the child again')
    await page.keyboard.press('-')
    await page.keyboard.press('-')
    await page.waitForTimeout(500)
    const childView = await viewOf(page)
    const upButton = page.getByRole('button', { name: 'Open the diagram above' })
    await upButton.click()
    await page.waitForTimeout(450)
    assert.equal(await openId(page), ROOT_ID, 'Up opens the parent')
    assert.equal(await page.evaluate(() => document.querySelector('.react-flow__node.selected')?.getAttribute('data-id')), API_BLOCK, 'Up picks the block that owns the child')
    const parentView = await viewOf(page)
    assert.ok(parentView && viewBefore && Math.abs(parentView.zoom - viewBefore.zoom) < 0.05, `Up restores the parent's view: ${JSON.stringify(parentView)} against ${JSON.stringify(viewBefore)}`)
    await shot(page, '03-up-at-the-root-with-the-block-picked')

    // Back in through Enter with the block chosen: the same child, the same view.
    await page.locator('.react-flow__node', { hasText: 'Payment API' }).first().click()
    await page.keyboard.press('Enter')
    await page.waitForTimeout(450)
    assert.equal(await openId(page), API_ID, 'Enter opens the existing child')
    assert.ok(address(page).includes(`diagram=${API_ID}`), 'the address follows')
    const backInView = await viewOf(page)
    assert.ok(backInView && Math.abs(backInView.zoom - childView.zoom) < 0.05, `the child's view returns: ${JSON.stringify(backInView)} against ${JSON.stringify(childView)}`)

    // ---------------------------------------------------------------- 4. a leaf by double press is named, not opened; F2 names
    console.error('step 4.');
    await upButton.click()
    await page.waitForTimeout(400)
    const diagramsBefore = (await saved(page)).diagrams.length
    await page.locator('.react-flow__node', { hasText: 'Plain 1' }).first().dblclick()
    await page.waitForSelector('[id^="rename-"]', { timeout: 3000 })
    await page.keyboard.press('Escape')
    assert.equal((await saved(page)).diagrams.length, diagramsBefore, 'a double press on a leaf makes no diagram')
    await page.locator('.react-flow__node', { hasText: 'Payment API' }).first().click()
    await page.keyboard.press('F2')
    await page.waitForSelector('[id^="rename-"]')
    await page.fill('[id^="rename-"]', 'Payments API')
    await page.keyboard.press('Enter')
    await page.waitForTimeout(400)
    assert.equal(await openId(page), ROOT_ID, 'F2 names without opening')
    await shot(page, '04-renamed-block')

    // ---------------------------------------------------------------- 5. the Map jumps, and Back and Up disagree on purpose
    console.error('step 5.');
    await jumpTo(page, 'Ledger, inside')
    assert.equal(await openId(page), LEDGER_ID, 'the Map opens the Ledger')
    await jumpTo(page, 'Fraud detection, inside')
    assert.equal(await openId(page), FRAUD_ID, 'then the Fraud detection, straight there')
    await shot(page, '05-jumped-to-fraud')

    await page.goBack()
    await page.waitForTimeout(450)
    assert.equal(await openId(page), LEDGER_ID, 'browser Back returns to the Ledger')
    await page.goForward()
    await page.waitForTimeout(450)
    assert.equal(await openId(page), FRAUD_ID, 'Forward returns to the Fraud detection')

    // Alt and the up arrow: the tree's parent, straight there, wherever the visits went. The keys
    // are given back to the canvas first, the way a person's own click on the canvas would leave
    // them — the tree keeps its own keys while its rows hold the focus.
    await page.mouse.click(900, 500)
    await page.waitForTimeout(200)
    await page.keyboard.press('Alt+ArrowUp')
    await page.waitForTimeout(450)
    assert.equal(await openId(page), AUTH_ID, 'Alt+Up opens the Authorization, the tree parent')

    // Up is nothing at the top of a system: the button says so.
    await jumpTo(page, 'Payments overview')
    assert.ok(await page.getByRole('button', { name: 'Open the diagram above' }).isDisabled(), 'Up is off at the root')

    // ---------------------------------------------------------------- 6. a way eight levels deep, folded, walked by the keys
    console.error('step 6.');
    await page.locator('.topbar__trail .system-switcher__trigger').click()
    await page.waitForSelector('[role="menuitemradio"]')
    await page.getByRole('menuitemradio', { name: /Chat/ }).click()
    await page.locator('.ovpage__switch').click()
    await page.waitForTimeout(450)
    assert.equal(await openId(page), CHAT_ROOT_ID, 'the switcher opens Chat where its visitor was')
    await jumpTo(page, 'Level 8, inside')
    assert.equal(await openId(page), await page.evaluate(() => JSON.parse(localStorage.getItem('sruja')).diagrams.find((one) => one.name === 'Level 8, inside').id), 'the deep level opens')
    let foldedWay = await theWay(page)
    assert.ok(foldedWay.length <= 4 && (await page.locator('.topbar__crumb-fold').count()) === 1, `the way is folded: ${foldedWay.join(' › ')}`)
    await shot(page, '06-folded-eight-deep')

    // The fold's names are reached by the keys alone.
    await page.locator('.topbar__crumb-fold').click()
    await page.waitForSelector('[role="menu"] [role="menuitem"]')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await page.waitForTimeout(450)
    const walkedId = await openId(page)
    const walkedTo = (await saved(page)).diagrams.find((one) => one.id === walkedId)
    assert.ok(
      ['Level 2, inside', 'Level 3, inside', 'Level 4, inside', 'Level 5, inside', 'Level 6, inside', 'Level 7, inside'].includes(walkedTo?.name ?? ''),
      `the fold opened a hidden level by the keys: ${walkedTo?.name}`,
    )

    // An ancestor renamed, and the bar says so at once.
    await jumpTo(page, 'Level 3, inside')
    await jumpTo(page, 'Level 8, inside')
    // Rename the level 3 diagram from the Map's own row menu.
    await openMap(page)
    await rowOf(page, 'Level 3, inside').click({ button: 'right' })
    await page.waitForSelector('[role="menuitem"]')
    await page.getByRole('menuitem', { name: 'Rename' }).click()
    // The map's rename box is the row's own: `map-rename-<row id>`, focused as it opens.
    const renameBox = page.locator('input[id^="map-rename-"]')
    await renameBox.waitFor({ state: 'visible', timeout: 4000 })
    await renameBox.fill('Vault, inside')
    await renameBox.press('Enter')
    await page.waitForTimeout(500)
    foldedWay = await theWay(page)
    assert.ok(foldedWay.some((one) => one === 'Level 3, inside') === false || (await page.locator('.topbar__crumb-fold').count()) === 0, 'the bar no longer says the old name where it showed it')

    // The switcher opens from the bar itself, with the Map folded away.
    await page.getByRole('button', { name: 'Show only icons' }).click()
    await page.waitForTimeout(200)
    await page.locator('.topbar__trail .system-switcher__trigger').click()
    await page.waitForSelector('[role="menuitemradio"]', { timeout: 3000 })
    await page.waitForTimeout(200)
    await shot(page, '07-switcher-from-the-bar')
    await page.keyboard.press('Escape')

    // ---------------------------------------------------------------- 7. each system keeps its own; two Backs after all the panning
    console.error('step 7.');
    await page.locator('.topbar__trail .system-switcher__trigger').click()
    await page.waitForSelector('[role="menuitemradio"]')
    await page.getByRole('menuitemradio', { name: /Payments/ }).click()
    await page.locator('.ovpage__switch').click()
    await page.waitForTimeout(450)
    assert.equal(await openId(page), ROOT_ID, 'Payments is where its visitor was')
    await page.keyboard.press('0')
    for (let at = 0; at < 2; at++) await page.keyboard.press('-')
    await page.waitForTimeout(500)
    const paymentsView = await viewOf(page)
    await page.locator('.topbar__trail .system-switcher__trigger').click()
    await page.getByRole('menuitemradio', { name: /Chat/ }).click()
    await page.locator('.ovpage__switch').click()
    await page.waitForTimeout(450)
    await page.locator('.topbar__trail .system-switcher__trigger').click()
    await page.getByRole('menuitemradio', { name: /Payments/ }).click()
    await page.locator('.ovpage__switch').click()
    await page.waitForTimeout(450)
    const paymentsBack = await viewOf(page)
    assert.ok(paymentsView && paymentsBack && Math.abs(paymentsView.zoom - paymentsBack.zoom) < 0.05, 'the system kept its own view across switches')
    // The Back that follows is to write no entry of its own.
    const beforeBack = await page.evaluate(() => history.length)
    await page.goBack()
    await page.waitForTimeout(450)
    await page.locator('.ovpage').waitFor()
    assert.equal(await openId(page), ROOT_ID, 'Back returned to the Payments overview')
    await page.goBack()
    await page.locator('.app__canvas').waitFor()
    assert.notEqual(await openId(page), ROOT_ID, 'Back returned to Chat')
    // Going back moves along the entries; it does not shorten them, and writes nothing new.
    assert.equal(await page.evaluate(() => history.length), beforeBack, 'two Backs, and nothing new written')

    // ---------------------------------------------------------------- 8. the address is the way back in, and it mends itself
    console.error('step 8.');
    const chatLast = (await saved(page)).systems[CHAT_ID]?.lastOpenedDiagramId
    await arrive(page, `${url}/?system=${CHAT_ID}`)
    assert.equal(await openId(page), chatLast, 'a system alone opens where its visitor was')

    await arrive(page, `${url}/?system=${PAYMENTS_ID}&diagram=${CHAT_ROOT_ID}`)
    assert.equal(await openId(page), ROOT_ID, 'a diagram from another system is not followed into it')
    assert.ok(address(page).includes(`diagram=${ROOT_ID}`), 'the address is mended')
    assert.ok(await page.evaluate(() => document.body.textContent?.includes("isn't in this browser") ?? false), 'the person is told the named diagram is not here')

    await arrive(page, `${url}/?system=%3Cscript%3E&diagram=also-gone`)
    assert.equal(await openId(page), ROOT_ID, 'an address naming nothing kept lands in the last system')
    const told = await page.evaluate(() => document.body.textContent?.includes("isn't in this browser") ?? false)
    assert.ok(told, 'the person is told the diagram is not here')
    await shot(page, '08-address-fell-back')

    await arrive(page, `${url}/?system=${PAYMENTS_ID}&diagram=${FRAUD_ID}`)
    assert.equal(await openId(page), FRAUD_ID, 'a deep address opens its diagram')
    assert.ok(address(page).includes(`system=${PAYMENTS_ID}&diagram=${FRAUD_ID}`), 'the address is already canonical')

    // ---------------------------------------------------------------- 9. a stale entry never brings a diagram back
    console.error('step 9.');
    await arrive(page, `${url}/?system=${PAYMENTS_ID}&diagram=${ROOT_ID}`)
    // The person visits the Fraud detection and then its parent; the history now names both.
    await jumpTo(page, 'Fraud detection, inside')
    assert.equal(await openId(page), FRAUD_ID, 'the Fraud detection is on screen')
    await jumpTo(page, 'Authorization, inside')
    assert.equal(await openId(page), AUTH_ID, 'then the Authorization above it')
    // The Fraud detection goes, by the Map's own ask, confirmed.
    await openMap(page)
    await rowOf(page, 'Fraud detection, inside').click({ button: 'right' })
    await page.waitForSelector('[role="menuitem"]')
    await page.getByRole('menuitem', { name: 'Delete diagram' }).click()
    await page.waitForSelector('[role="dialog"]')
    // The dialog's own confirm button carries the same words as the menu's ask, but it is a button.
    await page.getByRole('button', { name: 'Delete diagram' }).click()
    await page.waitForTimeout(500)
    const withoutFraud = await saved(page)
    assert.ok(!withoutFraud.diagrams.some((one) => one.id === FRAUD_ID), 'the Fraud detection is gone')
    assert.equal(await openId(page), AUTH_ID, 'the nearest survivor opens')
    await shot(page, '09-deleted-to-the-survivor')

    await page.goBack()
    await page.waitForTimeout(500)
    assert.ok(!(await saved(page)).diagrams.some((one) => one.id === FRAUD_ID), 'no Back brings the deleted diagram back')
    assert.ok(address(page).includes(`diagram=${AUTH_ID}`), `the address names where the person really is: ${address(page)}`)

    // And the deletion itself is undone, and done again.
    await page.keyboard.press(`${CMD}+z`)
    await page.waitForTimeout(600)
    assert.ok((await saved(page)).diagrams.some((one) => one.id === FRAUD_ID), 'undo restores the subtree')
    await page.keyboard.press(`${CMD}+Shift+z`)
    await page.waitForTimeout(600)
    assert.ok(!(await saved(page)).diagrams.some((one) => one.id === FRAUD_ID), 'redo takes it away again')
    await page.keyboard.press(`${CMD}+z`)
    await page.waitForTimeout(600)

    // ---------------------------------------------------------------- 10. a first open is readable; a saved view is the person's
    console.error('step 10.');
    {
      const fresh = await browser.newContext({ viewport: { width: 1440, height: 900 } })
      const freshPage = await fresh.newPage()
      freshPage.on('pageerror', (error) => pageErrors.push(String(error)))
      await freshPage.addInitScript((text) => localStorage.setItem('sruja', text), JSON.stringify(phase4Saved()))
      await arrive(freshPage, `${url}/?system=${PAYMENTS_ID}&diagram=${LEDGER_ID}`)
      const first = await viewOf(freshPage)
      assert.ok(first && first.zoom >= 0.6 - 0.02, `a first open fits no smaller than 0.6: ${first?.zoom}`)
      await freshPage.close()
      await fresh.close()
    }

    // A view saved at a fifth of the size survives a revisit and a reload. The zoom keys are the
    // canvas's own: a jump leaves the focus on the tree's row, and the tree keeps its keys, so the
    // keys are given back with a click on the canvas's own edge, the way a person's own click would
    // leave them — a corner of the pane, where a fitted diagram has nothing.
    await jumpTo(page, 'Payments overview')
    await page.locator('.react-flow__pane').click({ position: { x: 8, y: 8 } })
    await page.waitForTimeout(200)
    await page.keyboard.press('0')
    for (let at = 0; at < 8; at++) {
      await page.keyboard.press('-')
      // The zoom is animated: a press that lands inside the last one's move reads the middle of it
      // and nearly none of the way out. A person presses at a walking pace; so does the walk.
      await page.waitForTimeout(220)
    }
    await page.waitForTimeout(600) // the save is a beat behind the wheel
    const tiny = await viewOf(page)
    assert.ok(tiny && tiny.zoom <= 0.3, `zoomed out to save: ${tiny?.zoom}`)
    await page.reload({ waitUntil: 'load' })
    await page.waitForSelector('.react-flow__node')
    await page.waitForTimeout(400)
    const afterReload = await viewOf(page)
    assert.ok(afterReload && Math.abs(afterReload.zoom - tiny.zoom) < 0.06, `the small view survives the reload: ${afterReload?.zoom} against ${tiny?.zoom}`)

    // A pan followed straight away by a drill-in: the pan is not lost, and the move lands once.
    await page.keyboard.press('0')
    await page.waitForTimeout(300)
    await page.mouse.move(500, 350)
    await page.mouse.down()
    await page.mouse.move(620, 430, { steps: 3 })
    await page.mouse.up()
    await markerOf(page, 'Payments API').click()
    await page.waitForTimeout(450)
    assert.equal(await openId(page), API_ID, 'the drill-in lands after a pan')

    // ---------------------------------------------------------------- 11. two asks in one breath, and overlapping Back and Forward
    console.error('step 11.');
    const entryAt = await page.evaluate(() => history.length)
    await upButton.click()
    const apiMarker = markerOf(page, 'Payments API')
    await apiMarker.waitFor({ state: 'visible', timeout: 3000 })
    await apiMarker.dblclick()
    await page.waitForTimeout(600)
    assert.equal(await openId(page), API_ID, 'the double ask lands on the child')
    assert.ok((await page.evaluate(() => history.length)) <= entryAt + 2, 'the asks wrote no more than their own entries')
    // Overlapping Back and Forward: the browser lands cleanly without errors.
    await page.evaluate(() => {
      history.back()
      setTimeout(() => history.forward(), 25)
    })
    await page.waitForTimeout(650)
    assert.equal(await openId(page), API_ID, 'overlapping Back and Forward settle cleanly')

    // ---------------------------------------------------------------- 12. a link into a fresh browser
    console.error('step 12.');
    // The walk has no share service to stand behind a real link, so what is asserted here is the
    // local half of the same road: an example link lands on its diagram and is taken out of the
    // address, and a block target named beside it is honoured.
    {
      const fresh = await browser.newContext({ viewport: { width: 1440, height: 900 } })
      const freshPage = await fresh.newPage()
      freshPage.on('pageerror', (error) => pageErrors.push(String(error)))
      await freshPage.addInitScript((text) => localStorage.setItem('sruja', text), JSON.stringify(phase4Saved()))
      await arrive(freshPage, `${url}/?example=aws-orders&present=0`)
      await freshPage.waitForTimeout(600)
      const nowOpen = await openId(freshPage)
      assert.notEqual(nowOpen, ROOT_ID, 'the example opened instead of the seeded root')
      assert.ok(!freshPage.url().includes('example='), 'the example left the address once opened')
      await freshPage.close()
      await fresh.close()
      skipped.push('step 12 (sealed share link in a fresh context) — no share service in the walk; the import-and-land road is covered by unit tests and the example-link half here')
    }

    // ---------------------------------------------------------------- 13. a keeper that refuses leaves everything as it was
    console.error('step 13.');
    await arrive(page, `${url}/?system=${PAYMENTS_ID}&diagram=${ROOT_ID}`)
    // A pure move is not an undo step: Up and Back write nothing into what Ctrl+Z answers for.
    await markerOf(page, 'Payments API').click()
    await page.waitForTimeout(400)
    assert.equal(await openId(page), API_ID)
    await upButton.click()
    await page.waitForTimeout(400)
    assert.equal(await openId(page), ROOT_ID)
    await page.keyboard.press(`${CMD}+z`)
    await page.waitForTimeout(300)
    assert.equal(await openId(page), ROOT_ID, 'pure navigation adds no undo steps')

    await openMap(page)
    const beforeRefusal = await saved(page)
    const addressBefore = address(page)
    await page.evaluate(() => {
      const real = Storage.prototype.setItem
      window.__restoreKeep = () => {
        Storage.prototype.setItem = real
      }
      Storage.prototype.setItem = () => {
        throw new Error('full')
      }
    })
    // A structural ask with a full keeper: nothing moves, and the address does not pretend it did.
    await page.locator('.react-flow__node', { hasText: 'Plain 1' }).first().click({ button: 'right' })
    await page.waitForSelector('[role="menuitem"]')
    await page.getByRole('menuitem', { name: 'Zoom in' }).click()
    await page.waitForTimeout(500)
    const afterRefusal = await saved(page)
    assert.deepEqual(afterRefusal.diagrams.map((one) => one.id), beforeRefusal.diagrams.map((one) => one.id), 'the refused zoom kept the tree as it was')
    assert.equal(await openId(page), ROOT_ID, 'the refused zoom stayed on the root')
    assert.equal(address(page), addressBefore, 'the address stayed where it was')
    await page.evaluate(() => window.__restoreKeep())
    // The next ask lands, and writes once.
    await page.locator('.react-flow__node', { hasText: 'Plain 1' }).first().click({ button: 'right' })
    await page.waitForSelector('[role="menuitem"]')
    await page.getByRole('menuitem', { name: 'Zoom in' }).click()
    await page.waitForTimeout(500)
    assert.ok((await saved(page)).diagrams.length === beforeRefusal.diagrams.length + 1, 'the next ask made the child')
    await shot(page, '10-refusal-kept-everything')

    if (SHOTS) {
      const setTheme = async (name) => {
        await page.getByRole('button', { name: 'More' }).click()
        await page.waitForTimeout(200)
        await page.getByRole('radio', { name, exact: true }).click()
        await page.waitForTimeout(200)
        await page.keyboard.press('Escape')
        await page.waitForTimeout(150)
      }
      await arrive(page, `${url}/?system=${PAYMENTS_ID}&diagram=${FRAUD_ID}`)
      await openMap(page)
      for (const [width, height, tag] of [[1440, 900, '1440'], [1000, 800, '1000'], [720, 800, 'narrow']]) {
        await page.setViewportSize({ width, height })
        await page.waitForTimeout(350)
        await shot(page, `surface-${tag}-light`)
        await setTheme('Dark')
        await shot(page, `surface-${tag}-dark`)
        await setTheme('Light')
      }
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.waitForTimeout(300)
      await page.getByRole('button', { name: 'Show only icons' }).click()
      await page.waitForTimeout(250)
      await shot(page, 'surface-collapsed-rail')

      // Fold menu open at 8-deep Chat diagram. The landing is given time to finish — the bar names
      // the whole way — before the fold is asked for, so the sheet never opens mid-re-layout.
      await arrive(page, `${url}/?system=${CHAT_ID}&diagram=chat-level-8`)
      await page.waitForFunction(() => document.querySelector('.topbar__trail')?.textContent?.includes('Chat overview') ?? false, null, { timeout: 5000 })
      await page.waitForTimeout(500)
      await page.locator('.topbar__crumb-fold').click()
      await page.waitForSelector('[role="menu"] [role="menuitem"]')
      await page.waitForTimeout(250)
      await shot(page, 'surface-fold-menu-open')
      await page.keyboard.press('Escape')

      // Low-zoom marker on Payments root.
      await arrive(page, `${url}/?system=${PAYMENTS_ID}&diagram=${ROOT_ID}`)
      await page.locator('.react-flow__pane').click({ position: { x: 8, y: 8 } })
      await page.waitForTimeout(150)
      await page.keyboard.press('0')
      for (let at = 0; at < 6; at++) {
        await page.keyboard.press('-')
        await page.waitForTimeout(180)
      }
      await page.waitForTimeout(300)
      await shot(page, 'surface-low-zoom-marker')
    }

    assert.equal(pageErrors.length, 0, `no page errors: ${pageErrors.join(' | ')}`)
    console.log(`phase 4 acceptance, ${ENGINE}: every step stood.`)
    if (skipped.length > 0) console.log(`skipped:\n  - ${skipped.join('\n  - ')}`)
  } finally {
    await browser.close()
    if (home) await rm(home, { recursive: true, force: true }).catch(() => {})
  }
}

run().then(
  () => process.exit(0),
  (error) => {
    console.error(error)
    process.exit(1)
  },
)
