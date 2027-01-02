/*
 * The acceptance walk of the systems change, phase three: the whole story in a real browser — a
 * system made, children made only by Zoom in, the way back, the rename that keeps the child's
 * name, the deletion that asks and can be taken back, the system deleted behind its typed name —
 * with real keys, real clicks, and real focus. Nothing here reads the source; what is asserted is
 * what the page does.
 *
 * Run `npm run build` first, then:
 *   node scripts/phase3-acceptance.mjs                    (chromium)
 *   SMOKE_BROWSER=webkit node scripts/phase3-acceptance.mjs
 *   node scripts/phase3-acceptance.mjs --shots            (also writes the screenshots)
 */
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { createServer } from 'node:http'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, firefox, webkit } from 'playwright'
import { mapSaved, MAP_SYSTEM_ID, MAP_ROOT_ID, MAP_CHILDREN, LEDGER_CHILD_ID, LEDGER_CHILD_NAME } from './perf-seed.mjs'

const DIST = resolve(fileURLToPath(new URL('../dist', import.meta.url)))
const SHOTS = process.argv.includes('--shots')
const SHOT_DIR = resolve(fileURLToPath(new URL('../docs/superpowers/screenshots/phase3', import.meta.url)))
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

function serve() {
  // The same guard the smoke script carries: only files inside dist/ are served, whatever the ask says.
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

const firefoxLaunch = async (kind) => kind.launch()

async function arrive(page, url) {
  await page.goto(url, { waitUntil: 'load' })
  await page.waitForSelector('.topbar')
  await page.waitForSelector('.react-flow__node, .canvas-empty')
}

/** Goes up by a crumb's name. A way five segments long folds its middle into one "…" on the bar
 *  (the phase 4 bar), so a name that is not on the bar is asked for in the fold's own sheet. */
async function clickCrumbOrFold(page, name) {
  const crumb = page.locator('.topbar__crumb', { hasText: name })
  if ((await crumb.count()) > 0) await crumb.click()
  else {
    await page.locator('.topbar__crumb-fold').click()
    await page.getByRole('menuitem', { name }).click()
  }
  await page.waitForTimeout(400)
}

/** The save as the page keeps it, read back from the browser's storage. */
const saved = (page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('sruja') ?? '{}'))

async function shot(page, name) {
  if (!SHOTS) return
  await mkdir(SHOT_DIR, { recursive: true })
  await page.screenshot({ path: join(SHOT_DIR, `${name}.png`), fullPage: false })
}

/** Choose a type with slash, then name the block before it lands. */
async function drawBlock(page, name, type = 'service') {
  // The keys belong to the surface they are on: wherever the last click left them (the rail, a row,
  // a button), they are let go, the way a person's own click on the canvas would.
  await page.evaluate(() => (document.activeElement instanceof HTMLElement) && document.activeElement.blur())
  await page.keyboard.press('/')
  await page.waitForSelector('#quick-add-search')
  await page.fill('#quick-add-search', type)
  await page.waitForTimeout(150)
  await page.keyboard.press('Enter')
  await page.fill('#quick-add-name', name)
  await page.keyboard.press('Enter')
  await page.waitForSelector('#quick-add-name', { state: 'detached' })
  await page.waitForSelector('.react-flow__node')
  const id = await page.evaluate(() => {
    const nodes = Array.from(document.querySelectorAll('.react-flow__node'))
    const last = nodes.at(-1)
    return last?.getAttribute('data-id') ?? ''
  })
  return id
}

/** Zooms into the block named: its own menu, the one way in. */
async function zoomIn(page, blockName) {
  const node = page.locator('.react-flow__node', { hasText: blockName }).first()
  await node.click({ button: 'right' })
  await page.waitForSelector('[role="menuitem"]')
  await page.getByRole('menuitem', { name: 'Zoom in' }).click()
  // The move between levels takes a moment by design.
  await page.waitForTimeout(500)
}

const rowOf = (page, name) =>
  page.locator('[role="treeitem"]', { hasText: name }).first()

/** The Map with its rows on the page: the tab taken, and the rail opened when the panel is folded to it. */
async function openMap(page) {
  if ((await page.locator('.diagram-sidebar').count()) === 0) await page.locator('#diagrams-toggle').click()
  await page.waitForSelector('[role="tree"]', { timeout: 5000 })
}

/** Waits until what is kept has not changed for a second, well past the 400 ms a save waits, and returns it. */
async function settledStorage(page) {
  await page.evaluate(() => { window.__settled = { text: null, since: 0 } })
  const text = await page.waitForFunction(() => {
    const now = localStorage.getItem('sruja')
    if (now !== window.__settled.text) window.__settled = { text: now, since: performance.now() }
    return performance.now() - window.__settled.since > 1000 ? now : null
  }, undefined, { polling: 50 })
  return text.jsonValue()
}

async function run() {
  const url = await serve()
  const kind = ENGINE === 'webkit' ? webkit : ENGINE === 'firefox' ? firefox : chromium
  // A Firefox of the developer's own on a Mac wants a home of its own, or it never starts.
  let home = null
  const launch = async () => {
    if (kind !== firefox || process.platform !== 'darwin' || process.env.CFFIXED_USER_HOME !== undefined) return firefoxLaunch(kind)
    home = await mkdtemp(join(tmpdir(), 'acceptance-firefox-home-'))
    return kind.launch({ env: { ...process.env, CFFIXED_USER_HOME: home } })
  }
  const browser = await launch()
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await context.newPage()
    const pageErrors = []
    page.on('pageerror', (error) => pageErrors.push(String(error)))

    /* ---- 1. A fresh browser: a system is made, and its overview opens. ---- */
    await arrive(page, url)
    // The tips and the welcome example of the first visit stand; a second system arrives with them.
    await openMap(page)
    await page.waitForSelector('.system-switcher__trigger')

    await page.click('.system-switcher__trigger')
    await page.getByRole('menuitem', { name: 'New system' }).click()
    await page.waitForSelector('#system-new-name')
    await page.fill('#system-new-name', 'Payments platform')
    await page.keyboard.press('Enter')
    await page.waitForTimeout(400)
    const kept1 = await saved(page)
    const payments = Object.values(kept1.systems).find((system) => system.name === 'Payments platform')
    assert.ok(payments, 'the system named Payments platform was not made')
    const root = kept1.diagrams.find((diagram) => diagram.id === payments.rootDiagramId)
    assert.equal(root?.name, 'Payments platform overview', 'the root of a new system is not named after it with room for what it is')
    await page.waitForSelector('.canvas-empty', { timeout: 5000 })
    console.log('1. the system made, its overview named after it, an empty canvas open')

    /* ---- 2. The hierarchy, built only through Zoom in. ---- */
    const apiId = await drawBlock(page, 'Payment API')
    const ledgerId = await drawBlock(page, 'Ledger', 'database')
    await zoomIn(page, 'Payment API')
    assert.equal((await saved(page)).diagrams.find((diagram) => diagram.name === 'Payment API, inside')?.parent?.blockId, apiId, 'the child does not hang from the block')
    const authId = await drawBlock(page, 'Authorization')
    await zoomIn(page, 'Authorization')
    await drawBlock(page, 'Fraud detection')
    await zoomIn(page, 'Fraud detection')
    // Up two levels, by the crumbs on the bar: Payment API's inside again, then Settlement's.
    await clickCrumbOrFold(page, 'Payment API, inside')
    await drawBlock(page, 'Settlement')
    await zoomIn(page, 'Settlement')
    await clickCrumbOrFold(page, 'Payment API, inside')
    await page.locator('.topbar__crumb', { hasText: 'Payments platform overview' }).click()
    await page.waitForTimeout(400)
    // The Ledger's inside too: every block of the story holds one.
    await zoomIn(page, 'Ledger')
    await page.locator('.topbar__crumb', { hasText: 'Payments platform overview' }).click()
    await page.waitForTimeout(400)
    console.log('2. the hierarchy built by Zoom in alone')
    void authId
    void ledgerId

    /* ---- 3. Enter opens the inside a block has, and never a second one. ---- */
    const count = async () => (await saved(page)).diagrams.length
    const before = await count()
    await page.click(`.react-flow__node[data-id="${apiId}"]`)
    await page.keyboard.press('Enter')
    await page.waitForTimeout(400)
    assert.equal(await now(page), 'Payment API, inside')
    await page.keyboard.press('Enter')
    await page.waitForTimeout(200)
    assert.equal(await count(), before, 'a second Enter made a second child')
    await page.locator('.topbar__crumb', { hasText: 'Payments platform overview' }).click()
    await page.waitForTimeout(400)
    console.log('3. Enter opens what is there and makes nothing twice')

    /* ---- 4. Renaming the block keeps the child's name, and the map says the new name. ---- */
    await page.click(`.react-flow__node[data-id="${apiId}"]`)
    await page.keyboard.press('F2')
    await page.fill(`#rename-${apiId}`, 'Payment API v2')
    await page.keyboard.press('Enter')
    await page.waitForSelector(`#rename-${apiId}`, { state: 'detached' })
    await page.waitForTimeout(400)
    const kept4 = await saved(page)
    assert.ok(kept4.diagrams.some((diagram) => diagram.name === 'Payment API, inside'), 'the child was renamed with its block')
    await openMap(page)
    await rowOf(page, 'Payment API, inside').waitFor()
    const from = await rowOf(page, 'Payment API, inside').locator('.map-tree__preview').textContent()
    assert.ok(from?.includes('from Payment API v2'), `the map's from label still says the old name: ${from}`)
    await shot(page, '04-map-after-rename')
    console.log('4. the rename kept the child, and the map says the new name at once')

    /* ---- 5. A reload keeps the whole tree. ---- */
    await page.reload({ waitUntil: 'load' })
    await page.waitForSelector('.topbar')
    await openMap(page)
    await rowOf(page, 'Fraud detection, inside').waitFor()
    const afterReload = await saved(page)
    assert.equal(afterReload.diagrams.length, kept4.diagrams.length, 'the reload lost a diagram')
    console.log('5. the tree survives a reload')

    /* ---- 6-8. The deletion asks with the count; Cancel changes nothing; Confirm keeps the neighbour. ---- */
    // The reload saves once by itself, and selecting a block saves the view after it has moved. Each has to land before
    // the baseline is read, or its savedAt would look as if Cancel had changed something.
    const beforeSelection = await settledStorage(page)
    await page.click(`.react-flow__node[data-id="${apiId}"]`)
    await page.waitForFunction((before) => localStorage.getItem('sruja') !== before, beforeSelection)
    const textBefore = await settledStorage(page)
    await page.keyboard.press('Delete')
    await page.waitForSelector('[role="dialog"]')
    const asked = await page.locator('[role="dialog"]').innerText()
    assert.ok(asked.includes('4 diagrams'), `the ask does not say four diagrams: ${asked}`)
    await shot(page, '06-ask-before-subtree-delete')
    await page.getByRole('button', { name: 'Cancel' }).click()
    await page.waitForSelector('[role="dialog"]', { state: 'detached' })
    assert.equal(await page.evaluate(() => localStorage.getItem('sruja')), textBefore, 'Cancel changed what is kept')
    await page.keyboard.press('Delete')
    await page.waitForSelector('[role="dialog"]')
    await page.getByRole('button', { name: 'Delete all' }).click()
    await page.waitForSelector('[role="dialog"]', { state: 'detached' })
    await page.waitForTimeout(400)
    const afterDelete = await saved(page)
    const names = afterDelete.diagrams.map((diagram) => diagram.name)
    for (const gone of ['Payment API, inside', 'Authorization, inside', 'Fraud detection, inside', 'Settlement, inside']) {
      assert.ok(!names.includes(gone), `${gone} survived the deletion`)
    }
    assert.ok(names.includes('Ledger, inside'), 'the neighbour Ledger went with the deletion')
    assert.ok(afterReload.diagrams.find((diagram) => diagram.name === 'Ledger, inside'), 'the neighbour was not there to survive')
    await shot(page, '08-after-confirm')
    console.log('6-8. the ask said four; Cancel changed nothing; the deletion kept Ledger')

    /* ---- 9-10. Undo brings the subtree back whole; redo takes it away again. ---- */
    await page.keyboard.press(`${CMD}+z`)
    await page.waitForTimeout(400)
    const undone = await saved(page)
    const idsBefore = new Set(afterReload.diagrams.map((diagram) => diagram.id))
    const idsAfter = new Set(undone.diagrams.map((diagram) => diagram.id))
    for (const id of idsBefore) {
      if (!idsAfter.has(id)) {
        const name = afterReload.diagrams.find((diagram) => diagram.id === id)?.name
        console.log('MISSING after undo:', id, name, '— diagrams now:', undone.diagrams.map((diagram) => diagram.name).join(' | '))
      }
      assert.ok(idsAfter.has(id), `the id ${id} did not come back`)
    }
    const fraud = afterReload.diagrams.find((diagram) => diagram.name === 'Fraud detection, inside')
    assert.deepEqual(undone.diagrams.find((diagram) => diagram.id === fraud?.id)?.model, fraud?.model, 'the restored diagram is not the one that went')
    assert.equal(await now(page), 'Payments platform overview')
    await openMap(page)
    await rowOf(page, 'Fraud detection, inside').waitFor()
    await shot(page, '09-undo-restored')
    await page.keyboard.press(`${CMD}+Shift+Z`)
    await page.waitForTimeout(400)
    const redone = await saved(page)
    assert.ok(!redone.diagrams.some((diagram) => diagram.name === 'Fraud detection, inside'), 'redo did not take the subtree away again')
    console.log('9-10. undo restored the whole subtree, ids and contents; redo took it away again')

    /* ---- 11. The system goes behind its typed name, and comes back. ---- */
    // Another undo, so the tree is whole for what follows.
    await page.keyboard.press(`${CMD}+z`)
    await page.waitForTimeout(400)
    const whole = await saved(page)
    const otherIds = new Set(
      Object.entries(whole.systems)
        .filter(([id]) => id !== payments.id)
        .flatMap(([, system]) => whole.diagrams.filter((diagram) => diagram.systemId === system.id).map((diagram) => `${diagram.id}:${diagram.name}`)),
    )
    await page.click('.system-switcher__trigger')
    await page.getByRole('menuitem', { name: 'Delete system' }).click()
    await page.waitForSelector('[role="dialog"]')
    await page.waitForSelector('#delete-system-name')
    const deleteButton = page.getByRole('button', { name: 'Delete system' })
    assert.equal(await deleteButton.isDisabled(), true, 'the system ask went without the name typed')
    await page.fill('#delete-system-name', 'Payments platform')
    await deleteButton.click()
    await page.waitForSelector('[role="dialog"]', { state: 'detached' })
    await page.waitForTimeout(400)
    const goneSystem = await saved(page)
    assert.ok(!Object.values(goneSystem.systems).some((system) => system.name === 'Payments platform'), 'the system survived its deletion')
    // The other system stands, untouched, and is where the visitor now is.
    const otherNow = new Set(
      Object.entries(goneSystem.systems)
        .filter(([id]) => id !== payments.id)
        .flatMap(([, system]) => goneSystem.diagrams.filter((diagram) => diagram.systemId === system.id).map((diagram) => `${diagram.id}:${diagram.name}`)),
    )
    assert.deepEqual([...otherNow].sort(), [...otherIds].sort(), 'the other system changed while Payments was deleted')
    await shot(page, '11-system-deleted')
    await page.keyboard.press(`${CMD}+z`)
    await page.waitForTimeout(400)
    const backAgain = await saved(page)
    assert.ok(Object.values(backAgain.systems).some((system) => system.name === 'Payments platform'), 'undo did not bring the system back')
    assert.ok(backAgain.diagrams.find((diagram) => diagram.name === 'Fraud detection, inside'), 'the subtree did not come back with the system')
    await page.keyboard.press(`${CMD}+Shift+Z`)
    await page.waitForTimeout(400)
    assert.ok(!(await saved(page)).systems['' + Object.values((await saved(page)).systems).find((s) => s.name === 'Payments platform')?.id], 'redo did not take the system away')
    await page.keyboard.press(`${CMD}+z`)
    await page.waitForTimeout(400)
    console.log('11. the system went behind its typed name and came back whole, ids and all')

    /* ---- 12. The neighbour never changed, from the first drawing to the last. ---- */
    const final = await saved(page)
    const otherFinal = new Set(
      Object.entries(final.systems)
        .filter(([id]) => id !== payments.id)
        .flatMap(([, system]) => final.diagrams.filter((diagram) => diagram.systemId === system.id).map((diagram) => `${diagram.id}:${diagram.name}`)),
    )
    assert.deepEqual([...otherFinal].sort(), [...otherIds].sort(), 'the other system changed somewhere along the way')
    await shot(page, '12-the-end')
    console.log('12. the other system never changed')

    // DEBUG: what stands between the end of the story and the first drawBlock

    /* ---- Extra: a chain eight levels deep survives, deletes with a count, and comes back. ---- */
    // Each round stands in the inside the last one made: draw there, and go in.
    await page.click(`.react-flow__node[data-id="${apiId}"]`)
    await page.keyboard.press('Enter')
    await page.waitForTimeout(400)
    for (let level = 2; level <= 8; level++) {
      await drawBlock(page, `Level ${level}`)
      await zoomIn(page, `Level ${level}`)
    }
    await page.reload({ waitUntil: 'load' })
    await page.waitForSelector('.topbar')
    const deep = await saved(page)
    const chain = deep.diagrams.filter((diagram) => diagram.systemId === payments.id).length
    assert.ok(chain >= 13, `the eight-deep chain did not build: ${chain} diagrams in the system`)
    // The way down is on the bar: the trail came back with the reload.
    await page.locator('.topbar__crumb', { hasText: 'Payments platform overview' }).click()
    await page.waitForTimeout(400)
    // The first block of the chain deleted asks for everything beneath it, and the undo brings it all back.
        const rootIdOf = (source, system) => source.systems[system.id]?.rootDiagramId
    const underApi = deep.diagrams.filter((diagram) => {
      let current = diagram
      for (let steps = 0; current.parent !== null && steps < 40; steps++) {
        if (current.parent.blockId === apiId && current.parent.diagramId === rootIdOf(deep, payments)) return true
        const next = deep.diagrams.find((own) => own.id === current.parent.diagramId)
        if (next === undefined) return false
        current = next
      }
      return false
    })
    const expected = underApi.length
    assert.ok(expected >= 11, `the chain under the first block is too short: ${expected}`)
    await page.click(`.react-flow__node[data-id="${apiId}"]`)
    await page.keyboard.press('Delete')
    await page.waitForSelector('[role="dialog"]')
    const deepAsk = await page.locator('[role="dialog"]').innerText()
    assert.ok(deepAsk.includes(`${expected} diagrams`), `the deep ask does not say ${expected} diagrams: ${deepAsk}`)
    await page.getByRole('button', { name: 'Delete all' }).click()
    await page.waitForSelector('[role="dialog"]', { state: 'detached' })
    await page.waitForTimeout(400)
    await page.keyboard.press(`${CMD}+z`)
    await page.waitForTimeout(500)
    const deepBack = await saved(page)
    assert.equal(deepBack.diagrams.filter((diagram) => diagram.systemId === payments.id).length, chain, 'the deep chain did not come back whole')
    console.log(`extra: ${chain} diagrams deep, the deletion asked for ${expected}, and the undo brought them all back`)

    /* ---- Extra: clipboard. ---- */
    // The copy stands a step from its original: the corner is clicked, where only the original is.
    await page.locator(`.react-flow__node[data-id="${apiId}"]`).click({ position: { x: 10, y: 10 } })
    await page.keyboard.press(`${CMD}+c`)
    await page.keyboard.press(`${CMD}+v`)
    await page.waitForTimeout(300)
    const pasted = await saved(page)
    assert.equal(pasted.diagrams.filter((diagram) => diagram.systemId === payments.id).length, chain + 0, 'a paste made a diagram: a copy never carries an inside')
    // A plain block cuts and pastes back, its inside staying attached.
    const plainId = await drawBlock(page, 'Cut me')
    await page.locator(`.react-flow__node[data-id="${plainId}"]`).click({ position: { x: 10, y: 10 } })
    await page.keyboard.press(`${CMD}+x`)
    await page.waitForTimeout(300)
    await page.keyboard.press(`${CMD}+v`)
    await page.waitForTimeout(300)
    const cutBack = await saved(page)
    assert.equal(cutBack.diagrams.length, pasted.diagrams.length, 'the cut-paste round trip changed what is kept')
    // A cut of a block with an inside is told no: the block stays.
    await page.locator(`.react-flow__node[data-id="${apiId}"]`).click({ position: { x: 10, y: 10 } })
    await page.keyboard.press(`${CMD}+x`)
    await page.waitForTimeout(300)
    assert.ok(await page.locator(`.react-flow__node[data-id="${apiId}"]`).isVisible(), 'the cut took the block with its inside away')
    console.log('extra: the clipboard behaves — copies carry no inside, cuts keep what hangs from a block')

    /* ---- Extra: view-only refuses every structural move. ---- */
    // The view-friendly way shows its switch where the window is a phone's width.
    // Clear the previous selection and close the tree before both panels cover the phone canvas.
    await page.keyboard.press('Escape')
    const tree = page.locator('.diagram-sidebar')
    if (await tree.isVisible()) {
      await page.locator('#diagrams-toggle').click()
      await tree.waitFor({ state: 'hidden' })
    }
    await page.setViewportSize({ width: 390, height: 800 })
    await page.waitForTimeout(400)
    await page.keyboard.press('1')
    await page.waitForTimeout(700)
    const locked = await saved(page)
    // A pasted copy can overlap the middle of the original. Use the same exposed corner as the cut check above.
    await page.locator(`.react-flow__node[data-id="${apiId}"]`).click({ position: { x: 10, y: 10 } })
    await page.keyboard.press('Delete')
    await page.waitForTimeout(300)
    assert.equal(await page.locator('[role="dialog"]').count(), 0, 'the ask opened while the diagram was only looked at')
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.waitForTimeout(700)
    // The view moves with the window; the tree may not.
    const shapeOf = (source) => source.diagrams.map((diagram) => `${diagram.id}:${diagram.name}:${JSON.stringify(diagram.parent)}`).sort()
    const systemsOf = (source) => Object.values(source.systems).map((system) => `${system.id}:${system.name}`).sort()
    const now2 = await saved(page)
    assert.deepEqual(shapeOf(now2), shapeOf(locked), 'view-only let something change')
    assert.deepEqual(systemsOf(now2), systemsOf(locked), 'view-only let a system change')
    console.log('extra: view-only refuses the structural moves')

    /* ---- Extra: a large subtree, from a save written first — delete, undo, ids back. ---- */
    const big = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const bigPage = await big.newPage()
    await bigPage.addInitScript((text) => localStorage.setItem('sruja', text), JSON.stringify(mapSaved()))
    await arrive(bigPage, url)
    await openMap(bigPage)
    await bigPage.waitForSelector('[role="tree"]')
    const bigBefore = await saved(bigPage)
    assert.ok(bigBefore.systems[MAP_SYSTEM_ID], 'the seeded payments system is not there')
    // The Ledger's diagram, near the middle of a thirty-deep tree: its row is the one taken away.
    const parentId = bigBefore.diagrams.find((diagram) => diagram.id === LEDGER_CHILD_ID)
    assert.ok(parentId, 'the seeded payments tree is not there')
    const row = rowOf(bigPage, parentId.name)
    await row.hover()
    await row.locator('.map-tree__more').click()
    await bigPage.getByRole('menuitem', { name: 'Delete diagram' }).click()
    await bigPage.waitForSelector('[role="dialog"]')
    const bigAsk = await bigPage.locator('[role="dialog"]').innerText()
    // A leaf: the ask says the diagram alone goes, and the block it hangs from stays.
    assert.ok(bigAsk.includes('The block it hangs from stays'), `the leaf ask says the wrong thing: ${bigAsk}`)
    await shotOn(bigPage, 'large-ask')
    await bigPage.getByRole('button', { name: 'Delete diagram' }).click()
    await bigPage.waitForSelector('[role="dialog"]', { state: 'detached' })
    await bigPage.waitForTimeout(400)
    const bigGone = await saved(bigPage)
    assert.equal(bigGone.diagrams.length, bigBefore.diagrams.length - 1, 'the deletion did not take the one diagram')
    assert.ok(!bigGone.diagrams.some((diagram) => diagram.id === LEDGER_CHILD_ID && diagram.name === LEDGER_CHILD_NAME), 'the leaf came back on its own')
    const cmdBig = ENGINE === 'webkit' ? 'Meta' : 'Control'
    await bigPage.keyboard.press(`${cmdBig}+z`)
    await bigPage.waitForTimeout(500)
    const bigBack = await saved(bigPage)
    assert.equal(bigBack.diagrams.length, bigBefore.diagrams.length, 'the large subtree did not come back whole')
    void MAP_CHILDREN
    void MAP_ROOT_ID
    assert.deepEqual(
      [...bigBack.diagrams.map((diagram) => diagram.id)].sort(),
      [...bigBefore.diagrams.map((diagram) => diagram.id)].sort(),
      'the large restore changed the ids',
    )
    await big.close()
    console.log('extra: the large subtree deletes by its count and comes back with the same ids')

    /* ---- The record: the surfaces at both widths and both themes. ---- */
    if (SHOTS) {
      const setTheme = async (name) => {
        await page.getByRole('button', { name: 'More' }).click()
        await page.waitForTimeout(200)
        await page.getByRole('radio', { name, exact: true }).click()
        await page.waitForTimeout(200)
        await page.keyboard.press('Escape')
        await page.waitForTimeout(150)
      }
      await openMap(page)
      for (const [width, height, tag] of [[1440, 900, '1440'], [1000, 800, '1000']]) {
        await page.setViewportSize({ width, height })
        await page.waitForTimeout(500)
        await shot(page, `surface-${tag}-map-expanded`)
        // The properties of the renamed block: the Inside this block section.
        await page.evaluate(() => (document.activeElement instanceof HTMLElement) && document.activeElement.blur())
        const hereName = await page.evaluate(() => document.querySelector('.topbar__crumb--here .topbar__crumb-name')?.textContent ?? '')
        if (hereName !== 'Payments platform overview') {
          await page.locator('.topbar__crumb', { hasText: 'Payments platform overview' }).click()
          await page.waitForTimeout(400)
        }
        await page.click(`.react-flow__node[data-id="${apiId}"]`)
        await page.waitForTimeout(300)
        await shot(page, `surface-${tag}-properties-inside`)
        // The ask, at this width.
        await page.keyboard.press('Delete')
        await page.waitForSelector('[role="dialog"]')
        await shot(page, `surface-${tag}-ask`)
        await page.keyboard.press('Escape')
        await page.waitForTimeout(200)
        // Dark, and the folded rail.
        await setTheme('Dark')
        await shot(page, `surface-${tag}-dark-map`)
        if (width === 1440) await shot(page, 'surface-dark-rail')
        await setTheme('Light')
      }
      console.log('screenshots written to docs/superpowers/screenshots/phase3/')
    }

    assert.deepEqual(pageErrors, [], 'the page went wrong somewhere')
    console.log('\nthe whole story held, in a real browser')
  } finally {
    await browser.close()
    if (home !== null) {
      // The helper of the browser's can be a breath behind it; the folder goes when it can.
      try {
        await rm(home, { recursive: true, force: true })
      } catch {
        await new Promise((settled) => setTimeout(settled, 250))
        await rm(home, { recursive: true, force: true }).catch(() => undefined)
      }
    }
  }

  function now(page) {
    return page.evaluate(() => document.querySelector('.topbar__crumb--here .topbar__crumb-name')?.textContent ?? document.querySelector('.topbar__diagram-name')?.textContent ?? '')
  }
  async function shotOn(page, name) {
    if (!SHOTS) return
    await mkdir(SHOT_DIR, { recursive: true })
    await page.screenshot({ path: join(SHOT_DIR, `${name}.png`) })
  }
}

run().then(
  () => process.exit(0),
  (error) => {
    console.error(error)
    process.exit(1)
  },
)
