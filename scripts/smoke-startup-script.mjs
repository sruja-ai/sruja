/*
 * The page's own answer when a file the app cannot start without does not arrive (issue #656): the entry script, the
 * files it imports before anything runs, and the interface catalog the app waits for before it mounts. None of the
 * app's code can report that, so the page shows a message of its own with a Reload that works by keyboard and by
 * touch. Each file is blocked in turn at the width of a laptop and of a phone, in light and dark; the message must
 * read without the app's style sheets and under the content security policy the startup checks use; what the browser
 * saved must not change until the app has started again and reopened the diagram that was open. A slow load shows
 * help without announcing a failure. A page whose language is Spanish reads the message in Spanish, whether the
 * file that failed is the entry or that page's own catalog.
 */
import assert from 'node:assert/strict'

/** The files the app cannot start without: its entry, and what the entry imports before anything runs. */
const CORE = ['index', 'shared', 'react', 'canvas', 'icons', 'rolldown-runtime']

const OPEN_BLOCK = 'Startup script api'
const MESSAGE =
  'Sruja could not finish loading Part of the app did not arrive. Check your connection, then reload. The diagrams saved in this browser are still here. Design review checklist Reload'
const MESSAGE_ES =
  'Sruja no pudo terminar de cargar Parte de la aplicación no llegó. Revisa tu conexión y vuelve a cargar. Los diagramas guardados en este navegador siguen aquí. Lista de revisión del diseño Volver a cargar'

/** A workspace with one diagram that holds one block, kept as the app keeps it, with that diagram the open one. */
const saved = JSON.stringify({
  version: 3,
  open: 'startup-script',
  prefs: { theme: 'dark' },
  diagrams: [{
    id: 'startup-script',
    name: 'Startup script',
    model: { version: 1, nodes: [{ id: 'a', type: 'service', name: OPEN_BLOCK, props: {} }], edges: [], layout: { a: { x: 0, y: 0, w: 200, h: 64 } }, dismissed: [], packs: [{ id: 'core', version: '1.0.0' }] },
    viewport: { x: 0, y: 0, zoom: 1 },
    savedAt: 1,
    systemId: 'system-startup-script',
    parent: null,
  }],
  systems: { 'system-startup-script': { id: 'system-startup-script', name: 'Startup script', rootDiagramId: 'startup-script', createdAt: '', updatedAt: '' } },
})

/** The same workspace, kept by a browser whose language is Spanish: the shell and the app read Spanish from the start. */
const savedEs = JSON.stringify({ ...JSON.parse(saved), prefs: { ...JSON.parse(saved).prefs, locale: 'es' } })

/** Everything the app keeps in this browser, as raw text. */
const savedText = (page) =>
  page.evaluate(() => JSON.stringify(Object.keys(localStorage).filter((key) => key.startsWith('sruja')).sort().map((key) => [key, localStorage.getItem(key)])))

const failure = (page, words = 'could not finish loading') => page.getByRole('alert').filter({ hasText: words })
const openBlock = (page) => page.locator('.react-flow__node').filter({ hasText: OPEN_BLOCK })

/** How the message reads and stands: its words, the contrast of its text, the room it and Reload take, and where the focus is. */
const READ = () => {
  const failed = document.getElementById('startup-failed')
  const card = failed.firstElementChild
  const button = failed.querySelector('button')
  const title = failed.querySelector('h1')
  const text = failed.querySelector('p')
  const ink = (element) => getComputedStyle(element).color.match(/[\d.]+/g).slice(0, 3).map(Number)
  const fill = (element) => getComputedStyle(element).backgroundColor.match(/[\d.]+/g).slice(0, 3).map(Number)
  const toEye = ([r, g, b]) => [r, g, b].map((v) => v / 255).reduce((sum, v, at) => sum + (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4) * [0.2126, 0.7152, 0.0722][at], 0)
  const contrast = (one, other) => (Math.max(toEye(one), toEye(other)) + 0.05) / (Math.min(toEye(one), toEye(other)) + 0.05)
  const box = (element) => ({ x: element.getBoundingClientRect().x, y: element.getBoundingClientRect().y, width: element.getBoundingClientRect().width, height: element.getBoundingClientRect().height })
  const { x, y, width, height } = button.getBoundingClientRect()
  return {
    words: failed.innerText.replace(/\s+/g, ' ').trim(),
    contrast: { title: contrast(ink(title), fill(card)), text: contrast(ink(text), fill(card)), button: contrast(ink(button), fill(button)) },
    size: { title: parseFloat(getComputedStyle(title).fontSize), text: parseFloat(getComputedStyle(text).fontSize) },
    card: box(card),
    button: box(button),
    viewport: { width: innerWidth, height: innerHeight },
    focused: document.activeElement === button,
    covered: !button.contains(document.elementFromPoint(x + width / 2, y + height / 2)),
    sideways: document.documentElement.scrollWidth > innerWidth,
  }
}

/** A fresh browser that already keeps the workspace, so it has the saved diagrams and no copy of any file of the app. */
async function visitor(browser, url, { width, colorScheme, hasTouch, seed = saved }) {
  const context = await browser.newContext({
    viewport: { width, height: 680 },
    colorScheme,
    hasTouch,
    storageState: { cookies: [], origins: [{ origin: new URL(url).origin, localStorage: [{ name: 'sruja', value: seed }, { name: 'sruja:tips', value: 'put away' }] }] },
  })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  await page.goto(new URL('favicon.svg', url).href)
  return { context, page, before: await savedText(page) }
}

/** Presses Reload the way a keyboard or a finger would: by Enter where the focus was put, by a tap elsewhere. */
async function pressReload(page, hasTouch) {
  const loaded = page.waitForEvent('load')
  if (hasTouch) await failure(page).getByRole('button', { name: 'Reload' }).tap()
  else await page.keyboard.press('Enter')
  await loaded
}

/** The message for one file that does not arrive: it reads, it stands inside the window, Reload works, and nothing saved changes until the app starts. */
async function checkMissingFile(browser, url, { file, width, colorScheme, hasTouch, sheets, message = MESSAGE, seed, words = 'could not finish loading' }) {
  const { context, page, before } = await visitor(browser, url, { width, colorScheme, hasTouch, seed })
  try {
    const missing = new RegExp(`/assets/${file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-[^/]*\\.js$`)
    let asked = 0
    await page.route(missing, (route) => {
      asked += 1
      return route.abort()
    })
    // Without the style sheets of the app: the message must read on its own.
    if (!sheets) await page.route(/\.css$/, (route) => route.abort())
    await page.goto(url)
    await failure(page, words).waitFor()
    assert(asked > 0, `${file} was never asked for, so nothing was tested`)
    assert.equal(await savedText(page), before, `the start without ${file} changed what the browser saved`)
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
    assert.equal(await savedText(page), before, `leaving the page without ${file} changed what the browser saved`)

    const read = await page.evaluate(READ)
    const where = `${file} blocked at ${width}px, ${colorScheme}${sheets ? '' : ', no style sheets'}`
    const checklist = failure(page, words).getByRole('link')
    assert.equal(await checklist.getAttribute('href'), 'https://sruja.ai/system-design-review-checklist/')
    assert.equal(await checklist.getAttribute('target'), '_blank')
    assert.equal(read.words, message, `the message says something else with ${where}`)
    assert(read.contrast.title >= 4.5 && read.contrast.text >= 4.5 && read.contrast.button >= 4.5, `text of the message has too little contrast with ${where}: ${JSON.stringify(read.contrast)}`)
    assert(read.size.title >= 16 && read.size.text >= 15, `text of the message is too small with ${where}: ${JSON.stringify(read.size)}`)
    const inside = ({ x, y, width, height }) => x >= 0 && y >= 0 && x + width <= read.viewport.width && y + height <= read.viewport.height
    assert(inside(read.card) && inside(read.button), `the message or its Reload stands outside the window with ${where}: ${JSON.stringify(read)}`)
    assert(read.button.width >= 44 && read.button.height >= 44, `Reload is too small for a finger with ${where}: ${JSON.stringify(read.button)}`)
    assert(read.focused && !read.covered && !read.sideways, `Reload is not where the focus is, or is covered, or the page scrolls sideways, with ${where}: ${JSON.stringify(read)}`)

    // Reload while the file is still missing: the message comes back, and nothing saved changes.
    await pressReload(page, hasTouch)
    await failure(page, words).waitFor()
    assert.equal(await savedText(page), before, `reloading without ${file} changed what the browser saved`)

    // The file is back: Reload opens the diagram that was open.
    await page.unroute(missing)
    if (!sheets) await page.unroute(/\.css$/)
    await pressReload(page, hasTouch)
    await openBlock(page).waitFor()
    assert.equal(await page.locator('#startup-failed').count(), 0, 'the message was left on the page after the app started')
    assert.equal(await savedText(page), before, `starting again without ${file} once it is back changed what the browser saved`)
  } finally {
    await context.close()
  }
}

/** A stalled load offers help without claiming failure. The file can still arrive or fail. */
async function checkSlowFile(browser, url, arrives) {
  const { context, page, before } = await visitor(browser, url, { width: 1440, colorScheme: 'light', hasTouch: false })
  try {
    // Notes in the page itself when the message is shown, however briefly, and when a script reports that it did not load.
    await page.addInitScript(() => {
      const hidden = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'hidden')
      window.shownAt = []
      window.failedAt = null
      Object.defineProperty(HTMLElement.prototype, 'hidden', { ...hidden, set(value) { if (!value) window.shownAt.push(performance.now()); hidden.set.call(this, value) } })
      window.addEventListener('error', (event) => { if (event.target?.tagName === 'SCRIPT') window.failedAt = performance.now() }, true)
    })
    const pending = Promise.withResolvers()
    await page.route(/\/assets\/index-[^/]*\.js$/, async (route) => {
      await pending.promise
      return arrives ? route.continue() : route.abort()
    })
    await page.goto(url, { waitUntil: 'commit' })
    const loading = page.locator('#startup-loading')
    await loading.waitFor()
    const checklist = loading.locator('a')
    assert.equal(await checklist.isVisible(), false)
    // Skip the wait while keeping the entry script pending.
    await loading.evaluate((element) => element.getAnimations({ subtree: true }).forEach((animation) => animation.finish()))
    await checklist.waitFor()
    assert.equal(await checklist.getAttribute('href'), 'https://sruja.ai/system-design-review-checklist/')
    assert.equal(await failure(page).isVisible(), false)
    pending.resolve()
    await loading.waitFor({ state: 'hidden' })
    // When it arrives, the app starts and the message was never shown; when it fails, it is shown then for the first time, once.
    if (arrives) await openBlock(page).waitFor()
    else await failure(page).waitFor()
    const { shownAt, failedAt } = await page.evaluate(() => ({ shownAt: window.shownAt, failedAt: window.failedAt }))
    const seen = arrives ? shownAt : [shownAt.length, failedAt !== null && shownAt[0] >= failedAt]
    assert.deepEqual(seen, arrives ? [] : [1, true], `the message was shown ${arrives ? 'before the first file arrived' : 'before the first file had failed'}`)
    if (!arrives) assert.equal(await savedText(page), before, 'a first file that failed after a long wait changed what the browser saved')
  } finally {
    await context.close()
  }
}

/** The watch is a script written into the page, so it must run under the policy the startup checks hold the app to. */
async function checkPolicy(browser, url) {
  const { context, page, before } = await visitor(browser, url, { width: 1440, colorScheme: 'light', hasTouch: false })
  try {
    const missing = /\/assets\/index-[^/]*\.js$/
    await page.route(missing, (route) => route.abort())
    await page.route(url, async (route) => {
      const response = await route.fetch()
      await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': "script-src 'self' 'unsafe-inline'" } })
    })
    await page.goto(url)
    await failure(page).waitFor()
    assert.equal((await page.evaluate(READ)).words, MESSAGE, 'the message did not show under the content security policy')
    assert.equal(await savedText(page), before, 'the start under the content security policy changed what the browser saved')
    await page.unroute(missing)
    await page.unroute(url)
    await pressReload(page, false)
    await openBlock(page).waitFor()
  } finally {
    await context.close()
  }
}

export async function checkStartupScript(browser, url) {
  for (const file of CORE) {
    await checkMissingFile(browser, url, { file, width: 1440, colorScheme: 'light', hasTouch: false, sheets: true })
    await checkMissingFile(browser, url, { file, width: 390, colorScheme: 'dark', hasTouch: true, sheets: true })
  }
  await checkMissingFile(browser, url, { file: 'index', width: 390, colorScheme: 'light', hasTouch: true, sheets: true })
  await checkMissingFile(browser, url, { file: 'index', width: 1440, colorScheme: 'dark', hasTouch: false, sheets: true })
  await checkMissingFile(browser, url, { file: 'index', width: 390, colorScheme: 'light', hasTouch: true, sheets: false })
  await checkSlowFile(browser, url, true)
  await checkSlowFile(browser, url, false)
  await checkPolicy(browser, url)
  // The catalog the app waits for before it mounts is one of those files too: a page without its catalog keeps the
  // shell and says so in its own language, and starts once the catalog is back. The formatter beside it is required
  // the same way. The Spanish page is seeded with its saved language rather than a ?lang= query, so nothing is
  // written to storage at any point of the check.
  await checkMissingFile(browser, url, { file: 'messages.en', width: 1440, colorScheme: 'light', hasTouch: false, sheets: true })
  await checkMissingFile(browser, url, { file: 'format', width: 1440, colorScheme: 'light', hasTouch: false, sheets: true })
  await checkMissingFile(browser, url, { file: 'messages.es', width: 1440, colorScheme: 'light', hasTouch: false, sheets: true, message: MESSAGE_ES, seed: savedEs, words: 'no pudo terminar de cargar' })
  process.stdout.write('Startup: each file the app cannot start without, missing, says so with a Reload that works by keyboard and touch, and changes nothing saved.\n')
}
