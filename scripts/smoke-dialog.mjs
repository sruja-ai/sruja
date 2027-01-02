/*
 * A smoke test of the keyboard's travel inside a dialog, against a build made for the walk
 * (`bun run smoke:dialog` builds it with the walk's own dialog in it): a dialog that marks nothing
 * `data-first`, so the card itself takes the focus first, holding a link, a place to write, and a
 * button held disabled at the end — the cases the travel must answer. Tab and Shift+Tab go round
 * what the keys can reach and no further, in both directions, past either end coming round the
 * other way; the disabled button is no stop at all; the focus is never let out of the card; and
 * Escape, once the card is put away, gives the focus back to what opened it. A dialog of the app's
 * own — the ask before a system goes — is walked beside it, with the control it marks `data-first`
 * taking the focus first.
 *
 * Run `bun run smoke:dialog` (it builds the walk's own build into dist-dialog first). The browser
 * is Chromium unless `SMOKE_BROWSER` names another (`bun run playwright install chromium`).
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

const DIST = resolve(fileURLToPath(new URL(process.env.SMOKE_DIST ? `../${process.env.SMOKE_DIST}` : '../dist-dialog', import.meta.url)))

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

/** Where the focus stands now, said so the walk can hold it to its answers. */
const whereFocus = (page) =>
  page.evaluate(() => {
    const a = document.activeElement
    if (a === null || a === document.body) return 'nowhere'
    if (document.querySelector('.dialog') && !a.closest('.dialog')) return 'outside'
    // What is named is said by its name first — the opener, given the focus back, stands outside the card.
    if (a.id !== '') return `#${a.id}`
    const label = a.getAttribute('aria-label')
    if (label !== null && label !== '') return `[${label}]`
    if (a.closest('.dialog') === null) return 'outside'
    return a.tagName
  })

/** Opens the app and waits for the seeded diagram to be on screen. */
async function arrived(page, url) {
  await page.goto(url, { waitUntil: 'load' })
  await page.locator('.topbar').waitFor()
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if ((await page.locator('.react-flow__node').count()) >= ORDERS_BLOCKS) break
    await page.waitForTimeout(250)
  }
  assert.equal(await page.locator('.topbar__diagram-name').textContent(), 'Orders', 'the page did not open on the seeded "Orders" diagram')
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
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  await page.addInitScript(([key, tipsKey, saved]) => {
    localStorage.setItem(key, saved)
    localStorage.setItem(tipsKey, 'put away')
  }, [...KEYS, SEED])
  await arrived(page, url)

  // The walk's own dialog: nothing in it is marked `data-first`, so the card itself is where the
  // focus starts, and from there Shift+Tab is to reach the last stop — the place to write, the
  // button held disabled at the end being no stop at all. The card is opened by the keys, so the
  // opener holds the focus in every engine, and Escape is to give it back to them.
  await page.getByRole('button', { name: 'The walk of the keys' }).focus()
  await page.keyboard.press('Enter')
  await page.locator('.dialog').waitFor()
  assert.equal(await whereFocus(page), '[The walk of the keys]', 'the focus did not start on the card itself, where nothing is marked `data-first`')
  await page.keyboard.press('Shift+Tab')
  assert.equal(await whereFocus(page), '#dialog-probe-write', 'Shift+Tab from the card did not reach the last stop, past the disabled button at the end')
  console.log(`${LABEL}: with no \`data-first\` anywhere, the card took the focus first, and Shift+Tab from it reached the last stop.`)

  await page.getByRole('dialog').focus()
  // Round the card, both ways: from the card, Tab takes the first stop — the closing button — and
  // past the end the order comes round the other way, the disabled button never in it.
  await page.keyboard.press('Tab')
  assert.equal(await whereFocus(page), '[Close]', 'Tab from the card did not reach the first stop')
  await page.keyboard.press('Tab')
  assert.equal(await whereFocus(page), 'A', 'the keys did not reach the link')
  await page.keyboard.press('Tab')
  assert.equal(await whereFocus(page), '#dialog-probe-write', 'the keys did not reach the place to write')
  await page.keyboard.press('Tab')
  assert.equal(await whereFocus(page), '[Close]', 'the keys did not come round past the end, or stopped on the disabled button')
  await page.keyboard.press('Shift+Tab')
  assert.equal(await whereFocus(page), '#dialog-probe-write', 'Shift+Tab from the first stop did not come round to the last')
  await page.keyboard.press('Shift+Tab')
  assert.equal(await whereFocus(page), 'A', 'Shift+Tab did not walk back to the link')
  await page.keyboard.press('Shift+Tab')
  assert.equal(await whereFocus(page), '[Close]', 'Shift+Tab did not walk back to the first stop')
  assert.notEqual(await whereFocus(page), 'outside', 'the keys were let out of the card')
  console.log(`${LABEL}: Tab and Shift+Tab went round the card both ways, and the disabled button at the end was no stop at all.`)

  // Change the available controls while the dialog stays mounted.
  const card = page.getByRole('dialog')
  await card.evaluate((element) => {
    const extra = document.createElement('div')
    extra.innerHTML = `
      <button tabindex="-2">Skipped</button>
      <fieldset disabled><button>Unavailable</button></fieldset>
      <div inert><button>Inert</button></div>
      <button hidden>Hidden</button>
      <button style="visibility:hidden">Invisible</button>
      <input type="radio" name="mode" id="one">
      <input type="radio" name="mode" id="two" checked>
      <button tabindex="2" id="second">Second</button>
      <button tabindex="1" id="first">First</button>`
    element.append(extra)
  })
  await card.focus()
  for (const [key, target] of [
    ['Tab', '#first'], ['Tab', '#second'], ['Tab', '[Close]'],
    ['Tab', 'A'], ['Tab', '#dialog-probe-write'], ['Tab', '#two'],
    ['Shift+Tab', '#dialog-probe-write'], ['Tab', '#two'], ['Tab', '#first'],
  ]) {
    await page.keyboard.press(key)
    assert.equal(await whereFocus(page), target, `${key} should reach ${target}`)
  }
  // Remove all sequential stops while keeping the active control focusable by script.
  await card.evaluate((element) => {
    for (const control of element.querySelectorAll('a, textarea, input, button')) control.tabIndex = -1
  })
  for (const key of ['Tab', 'Shift+Tab']) {
    await page.keyboard.press(key)
    assert.equal(await whereFocus(page), '[The walk of the keys]', 'empty tab order must focus the card')
  }

  // A control that goes away, or is disabled, while it has the focus hands the focus to the card.
  for (const change of ['remove', 'disable']) {
    await card.evaluate((element, how) => {
      const going = document.createElement('button')
      going.addEventListener('click', () => (how === 'remove' ? going.remove() : (going.disabled = true)))
      element.append(going)
      going.focus()
    }, change)
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => document.activeElement === document.querySelector('.dialog__card'), undefined, { timeout: 2000 })
  }
  console.log(`${LABEL}: a control that was removed or disabled left the focus on the card.`)

  // Escape puts the card away, and the focus goes back to what opened it.
  await page.keyboard.press('Escape')
  await page.locator('.dialog').waitFor({ state: 'detached' })
  const stood = await whereFocus(page)
  assert.equal(stood, '#dialog-probe-open', `Escape did not give the focus back to what opened the card (it stands at ${stood})`)
  console.log(`${LABEL}: Escape put the card away and the focus went back to what opened it.`)

  // A dialog of the app's own: the ask before a system goes. What it marks `data-first` takes the
  // focus first, and the keys go round it without ever leaving the card.
  await openDiagrams(page)
  await page.locator('.palette .system-switcher__trigger').click()
  await page.getByRole('menuitem', { name: 'Delete system' }).click()
  await page.locator('#delete-system-name').waitFor()
  assert.equal(await whereFocus(page), '#delete-system-name', 'the ask before a system goes did not start on what it marks `data-first`')
  for (let step = 0; step < 6; step += 1) {
    await page.keyboard.press('Tab')
    assert.ok(await page.getByRole('dialog').evaluate((element) => element.contains(document.activeElement)), 'focus escaped Delete system')
  }
  await page.keyboard.press('Escape')
  await page.locator('.dialog').waitFor({ state: 'detached' })
  console.log(`${LABEL}: the ask before a system goes started on what it marks \`data-first\`, held the keys round itself, and answered to Escape.`)

  console.log(`${LABEL}: all the checks held — the card first with no \`data-first\`, Shift+Tab to the last stop, the round trip both ways past the disabled button, the focus given back, and the app's own ask walked beside it.`)
} finally {
  await browser.close()
  await putDown()
  await new Promise((finished) => server.close(finished))
}
