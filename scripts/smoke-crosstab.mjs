/*
 * A smoke test of two tabs in one browser, against what was built into dist/: it serves the build,
 * opens the app twice in one browser context — two pages that share the browser's storage, the way
 * two tabs of one browser do — and walks the race of the saving (the change, cross-tab): the edit
 * one tab queues while the other saves the same diagram must not be written over what the other
 * kept; the tab that fell behind keeps its version on screen, says so, offers it as a download, is
 * refused when it tries to go to another diagram, and writes nothing on the way out, so a reload
 * lands on what the other tab kept and takes nothing away. A deletion from the other tab is walked
 * the same way. And edits to two separate diagrams, one in each tab, must both be kept, since the
 * one has nothing to do with the other. The card is walked over an open Library as well, and Undo
 * and Redo of steps that change a diagram which is not open.
 *
 * Run `npm run build` first, then `npm run smoke:crosstab`. The browser is Chromium unless
 * `SMOKE_BROWSER` names another (`npx playwright install chromium`).
 */
import assert from 'node:assert/strict'
import { openDiagrams } from './smoke-landing.mjs'
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { chromium, firefox, webkit } from 'playwright'
import { checkUndoAcrossTabs } from './smoke-crosstab-undo.mjs'

const DIST = resolve(fileURLToPath(new URL('../dist', import.meta.url)))

const run = promisify(execFile)

const TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.ico', 'image/x-icon'],
])

/** Serves dist/ on a port of its own, the way a static host does. */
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

// The keys the app keeps under (STORAGE_KEY, src/io/storage.ts), and the tips of a first visit
// beside them, so nothing stands over the canvas.
const KEYS = ['sruja', 'sruja:tips']

const CORE = { id: 'core', version: '1.0.0' }

/** A service block, as the app keeps one. */
const block = (id, name) => ({ id, type: 'service', name, props: {} })

/** A small drawing of the given blocks, each with its place, as a save carries. */
function modelOf(...nodes) {
  const layout = {}
  nodes.forEach((node, i) => {
    layout[node.id] = { x: 40, y: 40 + i * 110, w: 210, h: 64 }
  })
  return { version: 1, nodes, edges: [], layout, dismissed: [], packs: [CORE] }
}

/**
 * The save the two tabs start from: one system, "Orders", whose root "Orders" holds two blocks and
 * beside it "Stock" with one — the first the tab that falls behind is working on, the second one
 * another diagram to go to.
 */
function seedSaved() {
  const savedAt = Date.now()
  return {
    version: 3,
    open: 'd1',
    prefs: {},
    systems: { sys: { id: 'sys', name: 'Orders', rootDiagramId: 'd1', createdAt: new Date(savedAt).toISOString(), updatedAt: new Date(savedAt).toISOString() } },
    diagrams: [
      { id: 'd1', name: 'Orders', model: modelOf(block('s1', 'Till'), block('s2', 'Counter')), viewport: { x: 0, y: 0, zoom: 1 }, savedAt, systemId: 'sys', parent: null },
      // Not at the top beside the root: every diagram of a system but the root hangs from a block (the change, systems).
      { id: 'd2', name: 'Stock', model: modelOf(block('s3', 'Shelf')), viewport: { x: 0, y: 0, zoom: 1 }, savedAt, systemId: 'sys', parent: { diagramId: 'd1', blockId: 's2' } },
    ],
  }
}

const SEED = JSON.stringify(seedSaved())
const ORDERS_BLOCKS = 2

/** What the tab believes is kept now, read straight out of the browser's storage. */
const keptOf = (page) =>
  page.evaluate(([key]) => {
    const raw = localStorage.getItem(key)
    return raw === null ? null : JSON.parse(raw)
  }, KEYS)

const nameOn = async (page) => (await page.locator('.topbar__diagram-name').textContent()) ?? ''
const blocksOn = (page) => page.locator('.react-flow__node').count()

/** Opens the app and waits for the seeded diagram to be on screen. */
async function arrived(page, url, who) {
  const wrong = []
  page.on('pageerror', (error) => wrong.push(error.message))
  await page.goto(url, { waitUntil: 'load' })
  await page.locator('.topbar').waitFor()
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if ((await blocksOn(page)) >= ORDERS_BLOCKS) break
    await page.waitForTimeout(250)
  }
  assert.equal(await nameOn(page), 'Orders', `${who} did not open on the seeded "Orders" diagram`)
  return wrong
}

/** Writes the seed into the browser's storage again and reloads the tab, so the next walk starts from it. */
async function restart(page, url, who) {
  await page.evaluate(([key, tipsKey, saved]) => {
    localStorage.setItem(key, saved)
    localStorage.setItem(tipsKey, 'put away')
  }, [...KEYS, SEED])
  await page.reload({ waitUntil: 'load' })
  await page.locator('.topbar').waitFor()
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if ((await blocksOn(page)) >= ORDERS_BLOCKS) break
    await page.waitForTimeout(250)
  }
  assert.equal(await nameOn(page), 'Orders', `${who} did not come back to the seeded "Orders" diagram`)
}

/** Seeds once, where the tab has nothing of its own yet: a reload keeps what the tabs wrote, as a reload does. */
const seedOnce = ([key, tipsKey, saved]) => {
  if (localStorage.getItem(tipsKey) !== null) return
  localStorage.setItem(key, saved)
  localStorage.setItem(tipsKey, 'put away')
}

/** Adds one block of the named kind, by a click in the blocks panel — an edit the 400 ms save is to carry. */
const addBlock = async (page, label) => {
  await page.locator('#canvas-add-button').click()
  const search = page.locator('#quick-add-search')
  await search.waitFor()
  await search.fill(label)
  await page.locator('#quick-add-list [role="option"]').filter({ hasText: label }).first().click()
}

// The engine the run speaks, and the name of it that every line of the summary says.
const ENGINES = { chromium, firefox, webkit }
const LABELS = { chromium: 'Chromium', firefox: 'Firefox', webkit: 'WebKit' }
const BROWSER = process.env.SMOKE_BROWSER ?? 'chromium'
const engine = ENGINES[BROWSER]
assert(engine, `SMOKE_BROWSER names no engine this smoke speaks: "${BROWSER}" (speak chromium, firefox or webkit)`)
const LABEL = LABELS[BROWSER]

/**
 * The other tab adds a block to "Orders", then this tab renames "Orders" from its open Library, so the
 * card comes up over the Library. The card must be on top with the focus in it, `press` must work both
 * buttons, and neither tab's version may be lost.
 */
async function cardOverLibrary(browser, url, { size, press }) {
  const at = `${size.width} by ${size.height}, by ${press}`
  const context = await browser.newContext({ viewport: size, hasTouch: press === 'touch' })
  const page = await context.newPage()
  await page.addInitScript(seedOnce, [...KEYS, SEED])
  const wrong = await arrived(page, url, 'the tab with the Library')
  const other = await context.newPage()
  await other.setViewportSize({ width: 1440, height: 900 })
  await arrived(other, url, 'the other tab')
  const pressButton = async (control) => {
    if (press === 'mouse') return control.click()
    if (press === 'touch') return control.tap()
    for (let tabs = 0; tabs < 4 && !(await control.evaluate((one) => one === document.activeElement)); tabs += 1) await page.keyboard.press('Tab')
    assert(await control.evaluate((one) => one === document.activeElement), `${at}: Tab did not reach the button`)
    return page.keyboard.press('Enter')
  }
  const card = page.getByRole('dialog', { name: 'This diagram changed in another tab' })
  const library = page.getByRole('dialog', { name: 'Library' })

  /** Leaves this tab on the card, with its own name for "Orders" and the other tab's block in what is kept. */
  const fallBehind = async (name, blocks) => {
    await page.locator('button.topbar__diagram, .topbar__home').locator('visible=true').first().click()
    // The diagrams sidebar holds a row of the same name; the ask goes to the Library's own.
    await library.getByRole('button', { name: 'Actions for Orders', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Rename' }).click()
    await page.locator('#library-rename-d1').fill(name)
    await addBlock(other, 'Database')
    await other.waitForFunction(
      ([key, count]) => JSON.parse(localStorage.getItem(key)).diagrams.find((diagram) => diagram.id === 'd1').model.nodes.length === count,
      [KEYS[0], blocks],
    )
    await page.locator('#library-rename-d1').press('Enter')
    await card.waitFor()
    await library.waitFor()
    for (const name of ['Download it', 'Reload']) {
      const onTop = await card.getByRole('button', { name }).evaluate((button) => {
        const box = button.getBoundingClientRect()
        return button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
      })
      assert(onTop, `${at}: "${name}" is covered`)
    }
    assert(await card.evaluate((one) => one.contains(document.activeElement)), `${at}: the focus is not in the card`)
  }

  await fallBehind('Named here', ORDERS_BLOCKS + 1)
  const offered = page.waitForEvent('download', { timeout: 10_000 })
  await pressButton(card.getByRole('button', { name: 'Download it' }))
  const download = await offered
  assert.match(download.suggestedFilename(), /named-here/i, `${at}: the download does not carry the name typed in this tab`)
  assert.equal(JSON.parse(await readFile(await download.path(), 'utf8')).nodes.length, ORDERS_BLOCKS, `${at}: the download is not this tab\u2019s drawing`)
  await card.waitFor({ state: 'detached' })
  await library.getByRole('button', { name: 'Close', exact: true }).click()
  await library.waitFor({ state: 'detached' })
  await page.locator('.react-flow__node').first().click()

  // The tab goes on holding its version apart until it is reloaded, so the card is reached afresh for its other button.
  await page.reload({ waitUntil: 'load' })
  await page.locator('.react-flow__node').nth(ORDERS_BLOCKS).waitFor()
  await fallBehind('Named here again', ORDERS_BLOCKS + 2)
  await Promise.all([page.waitForEvent('load'), pressButton(card.getByRole('button', { name: 'Reload' }))])
  await page.locator('.react-flow__node').nth(ORDERS_BLOCKS + 1).waitFor()
  assert.equal(await nameOn(page), 'Orders', `${at}: the reload did not open what the other tab saved`)
  const kept = (await keptOf(page)).diagrams.find((diagram) => diagram.id === 'd1')
  assert.deepEqual([kept.name, kept.model.nodes.length], ['Orders', ORDERS_BLOCKS + 2], `${at}: what the other tab saved was written over`)
  assert.deepEqual(wrong, [], `${at}: the page went wrong`)
  await context.close()
}

const { server, url } = await serve()

// As in the walk smoke: Firefox on a Mac of the newest round quits before drawing anything unless
// CoreFoundation's home is pointed at a directory of the run's own (microsoft/playwright#42768).
async function launchBrowser() {
  if (engine !== firefox || process.platform !== 'darwin' || process.env.CFFIXED_USER_HOME !== undefined) {
    return { browser: await engine.launch(), putDown: async () => {} }
  }
  const home = await mkdtemp(join(tmpdir(), 'smoke-firefox-home-'))
  const browser = await engine.launch({ env: { ...process.env, CFFIXED_USER_HOME: home } })
  return {
    browser,
    putDown: async () => {
      try {
        await run('chmod', ['-R', '-N', home])
        await rm(home, { recursive: true, force: true })
      } catch {
        await new Promise((settled) => setTimeout(settled, 250))
        await run('chmod', ['-R', '-N', home])
        await rm(home, { recursive: true, force: true })
      }
    },
  }
}

const { browser, putDown } = await launchBrowser()

try {
  // One context, two pages: pages of a context share the browser's storage, the way two tabs of one
  // browser do. The size is the context's: `BrowserContext.newPage` drops a page-level viewport.
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const a = await context.newPage()
  await a.addInitScript(seedOnce, [...KEYS, SEED])
  const wrongA = await arrived(a, url, 'the first tab')
  // The second tab opens after the first stands, on the same storage: what a second tab is.
  const b = await context.newPage()
  await b.addInitScript(seedOnce, [...KEYS, SEED])
  const wrongB = await arrived(b, url, 'the second tab')

  /*
   * The race: the second tab queues an edit, and the first tab saves the same diagram before the
   * second tab's save is due. What the first tab kept must stand — the second tab's save is held
   * back, its version stays on screen with the card over the page, going to another diagram is
   * refused, its edit is offered as a download, and a reload lands on what the first tab kept and
   * takes nothing away.
   */
  // Prepare the rename first so only its confirmation races the queued autosave.
  await a.locator('.topbar__home').click()
  await a.getByRole('dialog', { name: 'Library' }).getByRole('button', { name: 'Actions for Orders' }).click()
  await a.getByRole('menuitem', { name: 'Rename' }).dispatchEvent('click')
  await a.locator('#library-rename-d1').fill('Orders from A')
  await addBlock(b, 'Database')
  await a.locator('#library-rename-d1').press('Enter')
  const keptAfterA = await keptOf(a)
  assert.match(await a.title(), /^Orders from A.* — Sruja$/)
  assert.equal(keptAfterA?.diagrams.find((diagram) => diagram.id === 'd1')?.name, 'Orders from A', 'the first tab\u2019s rename did not reach the browser\u2019s storage')

  await b.locator('.dialog').getByText('This diagram changed in another tab').waitFor({ timeout: 10_000 })
  // The name the card says is the one the kept diagram carried when the tab fell behind, which may
  // be the one it was seeded with or the one the first tab renamed it to.
  await b.getByText(/"Orders[^"]*" was saved in another tab while you were working on it\. Your version is still on screen\./).waitFor()
  // The storage event can raise the dialog before the 400 ms autosave fires.
  await b.waitForTimeout(550)
  const keptAfterB = await keptOf(a)
  assert.equal(keptAfterB?.diagrams.find((diagram) => diagram.id === 'd1')?.name, 'Orders from A', 'the second tab\u2019s save put its version over what the first tab kept')
  assert.equal(
    keptAfterB?.diagrams.find((diagram) => diagram.id === 'd1')?.model.nodes.length,
    ORDERS_BLOCKS,
    'the second tab\u2019s queued block was written over the first tab\u2019s kept diagram',
  )
  assert.equal(await blocksOn(b), ORDERS_BLOCKS + 1, 'the second tab\u2019s own version did not stay on its screen')
  console.log(`${LABEL}: the tab that fell behind kept its version on screen and wrote nothing over what the first tab saved.`)

  // The card's own way out: the download carries the version on screen, edit included, and puts the
  // card away for the words to stand as a message instead.
  const offered = b.waitForEvent('download', { timeout: 10_000 })
  await b.locator('.dialog').getByRole('button', { name: 'Download it' }).click()
  const download = await offered
  const held = join(await mkdtemp(join(tmpdir(), 'smoke-crosstab-')), download.suggestedFilename())
  await download.saveAs(held)
  const handedOver = JSON.parse(await readFile(held, 'utf8'))
  assert.equal(
    handedOver.nodes.filter((node) => node.type === 'database').length,
    1,
    'the download offered to the tab that fell behind did not carry its queued edit',
  )
  console.log(`${LABEL}: the tab that fell behind downloaded its version, edit included.`)

  // Going to another diagram is refused while the tab holds its version apart.
  await b.locator('.topbar__home').click()
  await b.locator('.library__open').filter({ hasText: /^Stock/ }).click()
  await b.waitForTimeout(1_000)
  assert.equal(await nameOn(b), 'Orders', 'the second tab went to another diagram while its save was held back')
  console.log(`${LABEL}: going to another diagram was refused while the tab held its version apart.`)

  // The reload is the way on from there: nothing is written on the way out, so what the first tab
  // kept is what the tab comes back to.
  await b.reload({ waitUntil: 'load' })
  await b.locator('.topbar').waitFor()
  assert.equal(await nameOn(b), 'Orders from A', 'the reloaded tab did not land on what the first tab kept')
  assert.equal(await blocksOn(b), ORDERS_BLOCKS, 'the reloaded tab did not come back to the first tab\u2019s version of the diagram')
  assert.equal((await keptOf(b))?.diagrams.find((diagram) => diagram.id === 'd1')?.model.nodes.length, ORDERS_BLOCKS, 'the reload wrote the fallen-behind version over what the first tab kept')
  console.log(`${LABEL}: the reload landed on what the first tab kept, and took nothing away.`)

  /*
   * The same race with a deletion: the first tab takes the system away — the diagram the second tab
   * works on with it — and the second tab's save is held back all the same, with the words saying
   * what went, and the reload goes on without what went.
   */
  await restart(a, url, 'the first tab')
  await restart(b, url, 'the second tab')
  // Leave only the final confirmation pending before queuing the edit in B.
  await openDiagrams(a)
  await a.locator('.palette .system-switcher__trigger').click()
  await a.getByRole('menuitem', { name: 'Delete system' }).click()
  await a.locator('#delete-system-name').fill('Orders')
  await addBlock(b, 'Database')
  await a.locator('.dialog').getByRole('button', { name: 'Delete system' }).click()
  await b.waitForTimeout(550)
  const keptWithout = await keptOf(a)
  assert.equal(keptWithout?.diagrams.some((diagram) => diagram.id === 'd1'), false, 'the first tab\u2019s deletion of the system did not reach the browser\u2019s storage')

  // The card may say the diagram was saved or deleted in the other tab, by which of the two the tab
  // fell behind first: what must hold is that the tab was told, and wrote nothing over it after.
  await b.getByText(/"Orders" was (saved|deleted) in another tab while you were working on it\. Your version is still on screen\./).waitFor({ timeout: 10_000 })
  assert.equal(
    (await keptOf(b))?.diagrams.some((diagram) => diagram.id === 'd1'),
    false,
    'the second tab\u2019s save put the deleted diagram back into the browser\u2019s storage',
  )
  console.log(`${LABEL}: a deletion from the first tab was told to the second, and its save was held back all the same.`)
  const offeredDeleted = b.waitForEvent('download', { timeout: 10_000 })
  await b.locator('.dialog').getByRole('button', { name: 'Download it' }).click()
  const downloadDeleted = await offeredDeleted
  const heldDeleted = join(await mkdtemp(join(tmpdir(), 'smoke-crosstab-')), downloadDeleted.suggestedFilename())
  await downloadDeleted.saveAs(heldDeleted)
  assert.equal(JSON.parse(await readFile(heldDeleted, 'utf8')).nodes.filter((node) => node.type === 'database').length, 1, 'the download after the deletion did not carry the tab\u2019s edit')
  await b.reload({ waitUntil: 'load' })
  await b.locator('.topbar').waitFor()
  assert.notEqual(await nameOn(b), 'Orders', 'the reloaded tab claimed the diagram that went')
  console.log(`${LABEL}: after the deletion, the download carried the edit, and the reload went on without what went.`)

  /*
   * Two separate diagrams, one in each tab: neither save is about the other's diagram, so both must
   * be kept, and no card is to stand over either page.
   */
  await restart(a, url, 'the first tab')
  await restart(b, url, 'the second tab')
  // The second tab goes to "Stock" first, so the two tabs work on two separate diagrams from then on.
  await b.locator('.topbar__home').click()
  await b.locator('.library__open').filter({ hasText: /^Stock/ }).click()
  await b.waitForTimeout(1_000)
  assert.equal(await nameOn(b), 'Stock', 'the second tab did not go to "Stock"')
  assert.equal(await a.title(), 'Orders — Sruja')
  assert.equal(await b.title(), 'Stock · Orders — Sruja')
  await addBlock(a, 'Database')
  await b.waitForFunction(
    ([key]) => {
      const raw = localStorage.getItem(key)
      if (raw === null) return false
      const orders = JSON.parse(raw).diagrams.find((diagram) => diagram.id === 'd1')
      return orders !== undefined && orders.model.nodes.length === 3
    },
    KEYS,
    { timeout: 10_000 },
  )
  await addBlock(b, 'Database')
  await b.waitForFunction(
    ([key]) => {
      const raw = localStorage.getItem(key)
      if (raw === null) return false
      const stock = JSON.parse(raw).diagrams.find((diagram) => diagram.id === 'd2')
      return stock !== undefined && stock.model.nodes.length === 2
    },
    KEYS,
    { timeout: 10_000 },
  )
  const both = await keptOf(a)
  assert.equal(both?.diagrams.find((diagram) => diagram.id === 'd1')?.model.nodes.length, 3, 'the first tab\u2019s edit of "Orders" did not stay kept')
  assert.equal(both?.diagrams.find((diagram) => diagram.id === 'd2')?.model.nodes.length, 2, 'the second tab\u2019s edit of "Stock" did not stay kept')
  assert.equal(await b.locator('.dialog').count(), 0, 'a card stood over the page where no diagram was shared')
  assert.equal(await a.locator('.dialog').count(), 0, 'a card stood over the first tab where no diagram was shared')
  console.log(`${LABEL}: edits to two separate diagrams were both kept, and neither tab was held back.`)

  const desktop = { width: 1440, height: 900 }
  const phone = { width: 390, height: 844 }
  await Promise.all(
    [
      { size: desktop, press: 'mouse' },
      { size: desktop, press: 'keyboard' },
      { size: phone, press: 'touch' },
      { size: phone, press: 'keyboard' },
    ].map((one) => cardOverLibrary(browser, url, one)),
  )
  console.log(`${LABEL}: the card stood over the open Library, and both its buttons worked by mouse, touch and keyboard.`)

  await checkUndoAcrossTabs(browser, async (context) => {
    const page = await context.newPage()
    await page.addInitScript(seedOnce, [...KEYS, SEED])
    await page.goto(url, { waitUntil: 'load' })
    await page.locator('.react-flow__node').first().waitFor()
    return page
  })
  console.log(`${LABEL}: Undo and Redo wrote nothing over a diagram another tab had changed, said so, and worked when it had not.`)

  assert.equal(wrongA.length, 0, `the first tab went wrong: ${wrongA.join(' | ')}`)
  assert.equal(wrongB.length, 0, `the second tab went wrong: ${wrongB.join(' | ')}`)
  console.log(`${LABEL}: all the checks held \u2014 the race of two tabs on one diagram, the deletion from the other tab, and two separate diagrams kept apart.`)
} finally {
  await browser.close()
  await putDown()
  await new Promise((finished) => server.close(finished))
}
