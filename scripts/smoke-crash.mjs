/*
 * A smoke test of a page that goes wrong while it is drawn, against a build made for the walk
 * (`npm run smoke:crash` builds it with the walk's ask built in): it serves that build, opens the
 * app on a seeded diagram, asks the page to go wrong on its next drawing, and draws one more block
 * first — an edit the 400 ms save is never to carry, the crash standing in its way. The net under
 * the page must stand in the place of everything else and offer the drawing as it stands on screen;
 * the download must carry the edit that was never saved; what was kept before the crash must stand
 * untouched; and the reload must start the page again on what was kept.
 *
 * Run `npm run smoke:crash` (it builds the walk's own build into dist-crash first). The browser is
 * Chromium unless `SMOKE_BROWSER` names another (`npx playwright install chromium`).
 */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { chromium, firefox, webkit } from 'playwright'

const DIST = resolve(fileURLToPath(new URL(process.env.SMOKE_DIST ? `../${process.env.SMOKE_DIST}` : '../dist-crash', import.meta.url)))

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

/** The save the walk starts from: one system, "Orders", whose root holds two blocks. */
function seedSaved() {
  const savedAt = Date.now()
  return {
    version: 3,
    open: 'd1',
    prefs: {},
    systems: { sys: { id: 'sys', name: 'Orders', rootDiagramId: 'd1', createdAt: new Date(savedAt).toISOString(), updatedAt: new Date(savedAt).toISOString() } },
    diagrams: [
      { id: 'd1', name: 'Orders', model: modelOf(block('s1', 'Till'), block('s2', 'Counter')), viewport: { x: 0, y: 0, zoom: 1 }, savedAt, systemId: 'sys', parent: null },
    ],
  }
}

const SEED = JSON.stringify(seedSaved())
const ORDERS_BLOCKS = 2

/** What is kept now, read straight out of the browser's storage. */
const keptOf = (page) =>
  page.evaluate(([key]) => {
    const raw = localStorage.getItem(key)
    return raw === null ? null : JSON.parse(raw)
  }, KEYS)

const nameOn = async (page) => (await page.locator('.topbar__diagram-name').textContent()) ?? ''
const blocksOn = (page) => page.locator('.react-flow__node').count()

/** Opens the app and waits for the seeded diagram to be on screen. */
async function arrived(page, url) {
  const wrong = []
  page.on('pageerror', (error) => wrong.push(error.message))
  await page.goto(url, { waitUntil: 'load' })
  await page.locator('.topbar').waitFor()
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if ((await blocksOn(page)) >= ORDERS_BLOCKS) break
    await page.waitForTimeout(250)
  }
  assert.equal(await nameOn(page), 'Orders', 'the page did not open on the seeded "Orders" diagram')
  return wrong
}

/** Adds one block of the named kind, by a click in the blocks panel. */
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
  // Seed once. A reload must read the storage left by the crashed app.
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    storageState: {
      cookies: [],
      origins: [{ origin: new URL(url).origin, localStorage: [
        { name: KEYS[0], value: SEED },
        { name: KEYS[1], value: 'put away' },
      ] }],
    },
  })
  const page = await context.newPage()
  const wrongBefore = await arrived(page, url)
  await page.evaluate((target) => {
    window.srujaSmokeCrash = target
  }, ORDERS_BLOCKS + 1)
  try {
    await addBlock(page, 'Database')
  } catch (error) {
    // WebKit can detach the button while Playwright is still completing the click.
    if (!(await page.locator('.crash').isVisible())) throw error
  }

  // The net stands in the place of everything else, and says what is still here.
  await page.locator('.crash').waitFor({ timeout: 10_000 })
  assert.equal(await page.getByRole('button', { name: 'Download it' }).count(), 1, 'the net did not offer the download')
  assert.equal(await page.getByRole('button', { name: 'Reload' }).count(), 1, 'the net did not offer the reload')
  assert.equal(await blocksOn(page), 0, 'the net left what went wrong standing under it')
  // Give any outstanding debounce a chance to write before checking persistence.
  await page.waitForTimeout(550)
  const keptNow = await keptOf(page)
  assert.equal(keptNow?.diagrams.find((diagram) => diagram.id === 'd1')?.model.nodes.length, ORDERS_BLOCKS, 'the crash took what was kept with it, or saved the unsaved edit on its way down')
  console.log(`${LABEL}: the page went wrong with an unsaved edit, and the net stood in its place, saying what is still here.`)

  // The card's own way out: the download carries the drawing as it stands on screen, edit included.
  const offered = page.waitForEvent('download', { timeout: 10_000 })
  await page.getByRole('button', { name: 'Download it' }).click()
  const download = await offered
  const held = join(await mkdtemp(join(tmpdir(), 'smoke-crash-')), download.suggestedFilename())
  await download.saveAs(held)
  const handedOver = JSON.parse(await readFile(held, 'utf8'))
  assert.equal(
    handedOver.nodes.filter((node) => node.type === 'database').length,
    1,
    'the download offered under the net did not carry the edit that was never saved',
  )
  console.log(`${LABEL}: the download carried the drawing as it stood on screen, unsaved edit included.`)

  // The reload is the other way: the page starts again on what was kept, and nothing is corrupted.
  await Promise.all([
    page.waitForEvent('load', { timeout: 10_000 }),
    page.getByRole('button', { name: 'Reload' }).click(),
  ])
  await page.locator('.topbar').waitFor()
  await page.locator('.react-flow__node').nth(ORDERS_BLOCKS - 1).waitFor()
  assert.equal(await nameOn(page), 'Orders', 'the page did not start again on what was kept')
  assert.equal(await blocksOn(page), ORDERS_BLOCKS, 'the page did not come back to what was kept')
  const modelBefore = keptNow.diagrams.find((diagram) => diagram.id === 'd1').model
  assert.deepEqual((await keptOf(page)).diagrams.find((diagram) => diagram.id === 'd1')?.model, modelBefore, 'reload changed the saved model')
  // A crash the net catches is the net's to say; nothing of it runs loose on the page, before or after.
  assert.equal(wrongBefore.length, 0, `the page went wrong of its own accord: ${wrongBefore.join(' | ')}`)
  console.log(`${LABEL}: the reload started the page again on what was kept, and nothing was corrupted.`)
  console.log(`${LABEL}: all the checks held — the net, the download with the unsaved edit, and the reload on what was kept.`)
} finally {
  await browser.close()
  await putDown()
  await new Promise((finished) => server.close(finished))
}
