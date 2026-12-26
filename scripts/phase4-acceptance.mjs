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
import { build } from 'vite'
import { encryptShare, freshLinkText } from '../src/io/shareCrypto.ts'
import { EDIT_HEADER } from '../src/io/shareProtocol.ts'
import { answer } from '../server/src/service.ts'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { createServer } from 'node:http'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, firefox, webkit } from 'playwright'
import { phase4Saved, PAYMENTS_ID, ROOT_ID, API_ID, AUTH_ID, FRAUD_ID, LEDGER_ID, CHAT_ID, CHAT_ROOT_ID, API_BLOCK, AUTH_BLOCK } from './phase4-seed.mjs'

const DIST = resolve(fileURLToPath(new URL('../dist', import.meta.url)))
const SHOTS = process.argv.includes('--shots')
const SHOT_DIR = resolve(fileURLToPath(new URL('../docs/superpowers/screenshots/phase4', import.meta.url)))
const ENGINE = process.env.SMOKE_BROWSER ?? 'chromium'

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

function serve(root = DIST) {
  return new Promise((done) => {
    const server = createServer(async (request, response) => {
      try {
        const pathname = new URL(request.url ?? '/', 'http://localhost').pathname
        const file = resolve(root, pathname === '/' ? 'index.html' : `.${pathname}`)
        if (!file.startsWith(root)) return void response.writeHead(403).end()
        const body = await readFile(file)
        response.writeHead(200, { 'Content-Type': TYPES.get(extname(file)) ?? 'application/octet-stream' })
        response.end(body)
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

/** The bar's accessible location: nav label, switcher (when shown), ancestor crumbs, fold button, and current diagram name. */
async function wayParts(page) {
  return page.evaluate(() => {
    const nav = document.querySelector('.topbar__trail')
    const systemEl = nav?.querySelector('.system-switcher__trigger')
    const system = systemEl?.textContent?.trim() ?? null
    const ancestors = Array.from(nav?.querySelectorAll('.topbar__crumb-name') ?? []).map((one) => one.textContent?.trim() ?? '')
    const fold = nav?.querySelector('.topbar__crumb-fold')
    const current = document.querySelector('.topbar__diagram-name')?.textContent?.trim() ?? null
    return {
      navLabel: nav?.getAttribute('aria-label') ?? null,
      system,
      ancestors,
      foldLabel: fold?.getAttribute('aria-label') ?? null,
      foldCount: nav?.querySelectorAll('.topbar__crumb-fold').length ?? 0,
      current,
    }
  })
}

/** The way the bar tells it: the system (when shown), each ancestor crumb, then the current diagram name. */
async function theWay(page) {
  const parts = await wayParts(page)
  return [...(parts.system ? [parts.system] : []), ...parts.ancestors, ...(parts.current ? [parts.current] : [])]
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

// Only this context needs a service-enabled build. Keep the ordinary dist untouched.
async function checkSealedLink(browser, pageErrors) {
  const outDir = await mkdtemp(join(tmpdir(), 'phase4-share-'))
  const context = await browser.newContext()
  try {
    const service = 'https://share.invalid'
    await build({
      define: { 'import.meta.env.VITE_SHARE_SERVICE': JSON.stringify(service) },
      build: { outDir },
      logLevel: 'error',
    })
    const origin = await serve(outDir)
    const id = 'abcdefghijklmnop'
    const { diagrams } = phase4Saved()
    const bundle = { version: 2, diagrams: diagrams.slice(0, 2).map(({ id, name, model }) => ({ id, name, model })) }
    const sealed = await encryptShare(new TextEncoder().encode(JSON.stringify(bundle)))
    const page = await context.newPage()
    page.on('pageerror', (error) => pageErrors.push(String(error)))
    const bucket = new Map()
    const env = {
      ALLOWED_ORIGINS: origin, clientAddress: () => '127.0.0.1',
      SHARES: {
        get: async name => bucket.get(name) ?? null,
        head: async name => bucket.get(name) ?? null,
        put: async (name, bytes, { customMetadata }) => bucket.set(name, { customMetadata, arrayBuffer: async () => bytes }),
        delete: async name => bucket.delete(name),
      },
    }
    const address = service + '/s/' + id
    const headers = { Origin: origin, [EDIT_HEADER]: freshLinkText(32) }
    const uploaded = await answer(new Request(address, { method: 'PUT', headers, body: sealed.bytes }), env)
    assert.ok(uploaded.ok, 'the local share service accepted the sealed diagram')
    let opened = false
    await page.route(address, async route => {
      const request = route.request()
      const response = await answer(new Request(request.url(), { method: request.method(), headers: request.headers() }), env)
      opened = response.ok
      await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: Buffer.from(await response.arrayBuffer()) })
    })
    // Target the second diagram so simply opening the default one cannot pass.
    await arrive(page, `${origin}/#s=${id}&k=${sealed.key}&d=${API_ID}&b=${AUTH_BLOCK}`)
    await page.locator(`.react-flow__node.selected[data-id="${AUTH_BLOCK}"]`).waitFor({ timeout: 8000 })
    assert.equal(new URL(page.url()).hash, '', 'the sealed link left the address')
    assert.ok(opened, 'the recipient read the stored snapshot')
    assert.equal((await answer(new Request(address, { method: 'DELETE', headers }), env)).status, 204)
    assert.equal((await answer(new Request(address), env)).status, 404, 'stopped links cannot be fetched again')
  } finally {
    await context.close()
    await rm(outDir, { recursive: true, force: true })
  }
}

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
    const wayInfo = await wayParts(page)
    assert.equal(wayInfo.navLabel, 'The way here', 'the breadcrumb nav has its accessible label')
    assert.equal(wayInfo.current, 'Payment API, inside', 'the current diagram is shown in the bar title')
    assert.ok(!wayInfo.ancestors.includes('Payment API, inside'), 'the current diagram is not duplicated as an ancestor crumb')
    const way = await theWay(page)
    assert.deepEqual(way, ['Payments', 'Payments overview', 'Payment API, inside'], `the bar tells the way: ${way.join(' › ')}`)
    assert.equal(await page.evaluate(() => document.querySelector('.react-flow__node.selected')?.getAttribute('data-id') ?? null), null, 'nothing is picked on a plain arrival')
    await shot(page, '02-in-the-api-by-the-marker')

    // The press: the room round the mark is measured at three settled zooms (100%, ~50%, ~20%).
    // The room itself includes the mark's counter-scale (--mark-scale), so the true screen size is
    // `room * zoom * markScale`. Since PR #444 caps the room at 44 canvas units so it cannot bleed
    // into adjacent blocks, the expected screen size is 24×24 when 44*zoom >= 24 (zoom >= ~0.545),
    // and max(markRect, 44*zoom) below that. We also check real hit-testing via elementFromPoint.
    const up = page.getByRole('button', { name: 'Open the diagram above' })
    const settleZoom = async (targetZoom) => {
      await page.locator('.react-flow__pane').click({ position: { x: 8, y: 8 } })
      await page.keyboard.press('0')
      await page.waitForTimeout(300)
      for (let step = 0; step < 14; step++) {
        const current = await viewOf(page)
        if (current && current.zoom <= targetZoom + 0.02) break
        await page.keyboard.press('-')
        await page.waitForTimeout(260)
      }
      await page.waitForTimeout(300)
    }
    const roomAt = () =>
      page.evaluate(() => {
        const mark = document.querySelector('.opens-marker--corner')
        if (!mark) return null
        const wrap = mark.closest('.opens-marker-wrap')
        const room = getComputedStyle(mark, '::before')
        const canvas = mark.closest('.canvas')
        const zoom = Number((canvas && getComputedStyle(canvas).getPropertyValue('--zoom')) || 1) || 1
        const markScale = Number((wrap && getComputedStyle(wrap).getPropertyValue('--mark-scale')) || 1) || 1
        const rect = mark.getBoundingClientRect()
        const barBottom = document.querySelector('.topbar')?.getBoundingClientRect().bottom ?? 0
        const centerX = rect.left + rect.width / 2
        const centerY = rect.top + rect.height / 2
        const uncovered =
          centerY > barBottom && centerY < window.innerHeight && centerX > 0 && centerX < window.innerWidth
        const hit = uncovered ? document.elementFromPoint(centerX, centerY) : null
        return {
          zoom,
          markScale,
          w: parseFloat(room.width) * zoom * markScale,
          h: parseFloat(room.height) * zoom * markScale,
          markW: rect.width,
          markH: rect.height,
          y: rect.y,
          uncovered,
          hitsMark: Boolean(hit?.closest('.opens-marker-wrap')),
        }
      })

    for (const [name, targetZoom] of [['100%', 1], ['50%', 0.512], ['20%', 0.2]]) {
      if ((await openId(page)) !== ROOT_ID) await up.click()
      await page.waitForTimeout(350)
      await settleZoom(targetZoom)
      const room = await roomAt()
      assert.ok(room, `the mark is present at ${name}`)
      assert.ok(Math.abs(room.zoom - targetZoom) <= 0.08, `settled near ${name} zoom (got ${room.zoom.toFixed(3)})`)
      if (44 * room.zoom >= 24) {
        assert.ok(room.w >= 23.5 && room.h >= 23.5, `the mark is pressable at ${name}: ${room.w.toFixed(2)}×${room.h.toFixed(2)} on the screen`)
      } else {
        const expectedW = Math.max(room.markW, 44 * room.zoom)
        const expectedH = Math.max(room.markH, 44 * room.zoom)
        assert.ok(
          Math.abs(room.w - expectedW) <= 0.8 && Math.abs(room.h - expectedH) <= 0.8,
          `the mark keeps its capped #444 hit room at ${name} (zoom ${room.zoom.toFixed(3)}): got ${room.w.toFixed(2)}×${room.h.toFixed(2)}, expected ${expectedW.toFixed(2)}×${expectedH.toFixed(2)}`,
        )
      }
      if (room.uncovered) {
        assert.equal(room.hitsMark, true, `the mark answers elementFromPoint at ${name} (zoom ${room.zoom.toFixed(3)})`)
      }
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
    let foldedInfo = await wayParts(page)
    let foldedWay = await theWay(page)
    assert.ok(foldedWay.length <= 4 && foldedInfo.foldCount === 1, `the way is folded: ${foldedWay.join(' › ')}`)
    assert.equal(foldedInfo.current, 'Level 8, inside', 'the folded bar still names the current diagram')
    assert.ok(foldedInfo.foldLabel?.includes('Diagrams between') && foldedInfo.foldLabel?.includes('Level 8, inside'), `the fold button describes its hidden range: ${foldedInfo.foldLabel}`)
    await shot(page, '06-folded-eight-deep')

    // The fold's names are reached by the keys alone.
    await page.locator('.topbar__crumb-fold').click()
    await page.waitForSelector('[role="menu"] [role="menuitem"]')
    const foldedNames = await page.locator('[role="menu"] [role="menuitem"]').allTextContents()
    assert.ok(foldedNames.includes('Level 3, inside'), `the fold lists hidden ancestors: ${foldedNames.join(', ')}`)
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await page.waitForTimeout(450)
    const walkedId = await openId(page)
    const walkedTo = (await saved(page)).diagrams.find((one) => one.id === walkedId)
    assert.ok(
      ['Level 2, inside', 'Level 3, inside', 'Level 4, inside', 'Level 5, inside', 'Level 6, inside', 'Level 7, inside'].includes(walkedTo?.name ?? ''),
      `the fold opened a hidden level by the keys: ${walkedTo?.name}`,
    )

    // An ancestor renamed, and the bar says so at once (including inside the fold menu).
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
    foldedInfo = await wayParts(page)
    foldedWay = await theWay(page)
    assert.ok(!foldedWay.includes('Level 3, inside'), 'the visible bar no longer says the old name')
    if (foldedInfo.foldCount > 0) {
      await page.locator('.topbar__crumb-fold').click()
      await page.waitForSelector('[role="menu"] [role="menuitem"]')
      const renamedFold = await page.locator('[role="menu"] [role="menuitem"]').allTextContents()
      assert.ok(renamedFold.includes('Vault, inside'), `the fold menu shows the renamed ancestor: ${renamedFold.join(', ')}`)
      assert.ok(!renamedFold.includes('Level 3, inside'), `the fold menu dropped the old name: ${renamedFold.join(', ')}`)
      await page.keyboard.press('Escape')
    } else {
      assert.ok(foldedWay.includes('Vault, inside'), `the unfolded bar shows the renamed ancestor: ${foldedWay.join(' › ')}`)
    }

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
    }
    await checkSealedLink(browser, pageErrors)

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
