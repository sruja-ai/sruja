/*
 * The Spanish pilot's first-use journey, in the browser: a page asked for Spanish with `?lang=es` reads its chrome in
 * Spanish from the static shell to the empty canvas, adds a block through quick add, and keeps both the drawing and
 * the language across a reload; the one-time query leaves the address with the other parameters kept; an English page
 * never asks for the Spanish catalog at all; and choosing English under More changes the page at once, says so in a
 * message, writes nothing to the address, and survives going Back through the app's own history and a reload.
 *
 * The walk seeds a system of two diagrams, so there is a page of the app's own history to go Back to, and it must not
 * depend on translated pack names: the blocks it searches for and finds keep the names the packs write.
 *
 * Run from the browser smoke (npm run smoke:chromium / smoke:webkit / smoke:firefox) against a built dist/.
 */
import assert from 'node:assert/strict'
import { openDiagrams } from './smoke-landing.mjs'

/** A system of two diagrams, the second the inside of the first's block, so the app has its own history to walk. */
const SEED = JSON.stringify({
  version: 3,
  open: 'root1',
  prefs: {},
  diagrams: [
    {
      id: 'root1',
      name: 'Orders overview',
      model: { version: 1, nodes: [{ id: 'a', type: 'service', name: 'Gateway', props: {}, opens: 'leaf1' }], edges: [], layout: { a: { x: 0, y: 0, w: 200, h: 64 } }, dismissed: [], packs: [{ id: 'core', version: '1.0.0' }] },
      viewport: { x: 0, y: 0, zoom: 1 },
      savedAt: 1,
      systemId: 'sys1',
      parent: null,
    },
    {
      id: 'leaf1',
      name: 'Gateway, inside',
      model: { version: 1, nodes: [], edges: [], layout: {}, dismissed: [], packs: [{ id: 'core', version: '1.0.0' }] },
      viewport: { x: 0, y: 0, zoom: 1 },
      savedAt: 2,
      systemId: 'sys1',
      parent: { diagramId: 'root1', blockId: 'a' },
    },
  ],
  systems: { sys1: { id: 'sys1', name: 'Orders', rootDiagramId: 'root1', createdAt: '', updatedAt: '' } },
})

/** The Spanish catalog chunk, as the build names it. */
const SPANISH_CHUNK = /\/assets\/messages\.es-[^/]*\.js$/

/** Waits until the browser's saved preferences keep the language named, so a reload afterwards reads the same one. */
const keptIs = (page, locale) =>
  page.waitForFunction((want) => JSON.parse(localStorage.getItem('sruja') ?? '{}')?.prefs?.locale === want, locale, { timeout: 10_000 })

async function visit(browser, url, seed = null) {
  const options = { viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' }
  if (seed !== null) options.storageState = { cookies: [], origins: [{ origin: new URL(url).origin, localStorage: [{ name: 'sruja', value: seed }] }] }
  const context = await browser.newContext(options)
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  return { context, page }
}

const lang = (page) => page.evaluate(() => document.documentElement.lang)

/** An English page mounts on English alone: the Spanish catalog is never asked for, however far the first screen is used. */
async function checkEnglishAsksForNoSpanish(browser, url) {
  const { context, page } = await visit(browser, url)
  const spanish = []
  page.on('request', (request) => {
    if (SPANISH_CHUNK.test(request.url())) spanish.push(request.url())
  })
  try {
    await page.goto(url)
    await page.locator('.canvas-empty').getByRole('button', { name: 'Add a block' }).waitFor()
    assert.equal(await lang(page), 'en')
    assert.deepEqual(spanish, [], 'an English page asked for the Spanish catalog')

    await page.locator('#empty-add-block').click()
    await page.getByRole('button', { name: 'Type (optional)' }).click()
    await page.getByRole('combobox', { name: 'Search for a block to add' }).waitFor()
    await page.keyboard.press('Escape')
    await page.locator('#quick-add-name').press('Escape')
    assert.deepEqual(spanish, [], 'an English page asked for the Spanish catalog from quick add')
  } finally {
    await context.close()
  }
}

/** A first visit that asks for Spanish keeps the choice over a reload, before any diagram was ever saved. */
async function checkFreshVisitorKeepsSpanish(browser, url) {
  const { context, page } = await visit(browser, url)
  try {
    await page.goto(`${url}?lang=es`)
    await page.locator('.canvas-empty').getByRole('button', { name: 'Añadir un bloque' }).waitFor()
    await keptIs(page, 'es')
    await page.reload()
    await page.locator('.canvas-empty').getByRole('button', { name: 'Añadir un bloque' }).waitFor()
    assert.equal(await lang(page), 'es', 'a reload took a fresh visitor back to English')
    assert.equal(await page.evaluate(() => new URLSearchParams(location.search).get('lang')), null, 'the one-time query came back')
  } finally {
    await context.close()
  }
}

/** The journey of the pilot, start to finish, in Spanish, and the way back out of it. */
async function checkSpanishJourney(browser, url) {
  const { context, page } = await visit(browser, url, SEED)
  const spanish = []
  page.on('request', (request) => {
    if (SPANISH_CHUNK.test(request.url())) spanish.push(request.url())
  })
  try {
    await page.goto(`${url}?lang=es&utm=pilot`)
    await page.locator('.react-flow__node').filter({ hasText: 'Gateway' }).waitFor()
    // The one-time request was honoured for this visit, then removed from the address: what the app writes of the
    // open diagram may stand beside it, but the language never does, and what else came with the link is kept.
    const askedOf = (name) => page.evaluate((which) => new URLSearchParams(location.search).get(which), name)
    assert.equal(await askedOf('lang'), null, 'the one-time language query stayed in the address')
    assert.equal(await askedOf('utm'), 'pilot')
    assert.equal(await lang(page), 'es')
    await keptIs(page, 'es')

    // Quick add speaks Spanish; the block it finds keeps the pack's own name.
    await page.getByRole('button', { name: 'Añadir un bloque', exact: true }).click()
    await page.getByRole('button', { name: 'Tipo (opcional)' }).click()
    const search = page.getByRole('combobox', { name: 'Buscar un bloque para añadir' })
    await search.waitFor()
    await search.fill('data')
    await search.press('Enter')
    assert.equal(await page.locator('#quick-add-types').innerText(), 'Database')
    await page.getByLabel('Nombre del bloque').fill('Pedidos')
    await page.getByLabel('Nombre del bloque').press('Enter')
    await page.locator('.react-flow__node').filter({ hasText: 'Pedidos' }).waitFor()
    // The app may name the open diagram in the address; the language never joins it.
    assert.equal(await askedOf('lang'), null, 'adding a block wrote a language into the address')

    // A reload restores the drawing and the language together, from the one saved preference.
    await page.reload()
    await page.locator('.react-flow__node').filter({ hasText: 'Pedidos' }).waitFor()
    assert.equal(await lang(page), 'es')
    assert.equal(await page.locator('.canvas-empty').count(), 0)

    // Onto the second diagram of the system, so there is a page of the app's own history to come Back to.
    await openDiagrams(page)
    await page.locator('[role="treeitem"]').filter({ hasText: 'Gateway, inside' }).locator('.map-tree__line').click()
    await page.locator('.canvas-empty').waitFor()
    assert.equal(await page.locator('.canvas-empty h2').innerText(), 'Empieza un diagrama de sistema')

    // Choosing English in More changes the page at once, says so, and never touches the address.
    const address = await page.evaluate(() => location.href)
    await page.getByRole('button', { name: 'More', exact: true }).click()
    await page.getByRole('button', { name: 'Idioma' }).click()
    await page.getByRole('radio', { name: 'English' }).click()
    await page.locator('.toast').filter({ hasText: 'Language changed' }).waitFor()
    assert.equal(await lang(page), 'en')
    assert.equal(await page.evaluate(() => location.href), address, 'switching language wrote the address')
    await keptIs(page, 'en')
    // Both Spanish boots (this one and the reload) asked once for the Spanish catalog; the switch to English asked for nothing new.
    assert.equal(spanish.length, 2, `the Spanish catalog was asked for ${spanish.length} times by the switch: ${JSON.stringify(spanish)}`)

    // Back through the app's own history, then a reload: neither can put the Spanish back.
    await page.goBack()
    await page.locator('.react-flow__node').filter({ hasText: 'Gateway' }).waitFor()
    assert.equal(await lang(page), 'en')
    await page.reload()
    await page.locator('.react-flow__node').filter({ hasText: 'Gateway' }).waitFor()
    assert.equal(await lang(page), 'en')
    assert.equal(await page.locator('.canvas-empty').count(), 0)
    await keptIs(page, 'en')
    // The English pages after the switch never asked for the Spanish catalog either.
    assert.equal(spanish.length, 2, `the Spanish catalog was asked for ${spanish.length} times in total: ${JSON.stringify(spanish)}`)
  } finally {
    await context.close()
  }
}

export async function checkSpanishPilot(browser, url) {
  await checkEnglishAsksForNoSpanish(browser, url)
  await checkFreshVisitorKeepsSpanish(browser, url)
  await checkSpanishJourney(browser, url)
  process.stdout.write(
    'Spanish pilot: ?lang=es reads Spanish to the first block and keeps it over a reload, the one-time query leaves the address, English never asks for the Spanish catalog, and English survives More, Back and a reload.\n',
  )
}
