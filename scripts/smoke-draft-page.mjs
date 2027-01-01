/*
 * One page of the app for the checks of text being typed (#672): how a page is opened, how each field that saves on
 * blur is reached, and how a page is taken away. Used by the smoke-draft-*.mjs checks, which
 * scripts/smoke-webkit.mjs runs in the engine `SMOKE_BROWSER` names.
 */
import assert from 'node:assert/strict'
import { libraryExample, openDiagrams, resumeIfLanded } from './smoke-landing.mjs'

/** The keys the app keeps under: the diagrams (STORAGE_KEY, src/io/storage.ts) and the steps back of the tab (UNDO_KEY, src/state/undoKeeper.ts). */
export const KEPT = 'sruja'
const STEPS = 'sruja:undo'
/** The Load balancer of the example the review opens, by the id the canvas gives it. */
export const BLOCK = '.react-flow__node[data-id="lb1"]'

/** What the browser keeps, read straight out of its storage: the whole save as text, how many blocks the open diagram has, and how many steps back the tab keeps. */
export const kept = (page) =>
  page.evaluate(
    ([keptKey, stepsKey]) => {
      const saved = JSON.parse(localStorage.getItem(keptKey) ?? '{}')
      return { text: localStorage.getItem(keptKey) ?? '', nodes: saved.diagrams?.find((diagram) => diagram.id === saved.open)?.model.nodes.length ?? 0, steps: JSON.parse(sessionStorage.getItem(stepsKey) ?? 'null')?.past.length ?? 0 }
    },
    [KEPT, STEPS],
  )

/** Says the block is named `name` on the canvas. */
export const says = async (page, name) => assert.match((await page.locator(BLOCK).getAttribute('aria-label')) ?? '', new RegExp(`^${name}, `), `the Load balancer is not named "${name}" on the canvas`)

/** Waits for the example to be on screen and, on a phone, for the page to be drawing in rather than only looking. A page that comes back on the overview is returned to the drawing first. */
export async function settled(s, page) {
  // In front, as it is for a person: a tab behind another may be drawn no frames, and a block on the canvas is not
  // on show until it is measured.
  await page.bringToFront()
  await page.locator('.topbar').waitFor()
  await page.locator('.react-flow__node, .canvas-empty, .ovpage').first().waitFor()
  // The page comes back where it was left, and the overview stands in place of the drawing.
  if (await page.locator('.ovpage').isVisible()) await s.activate(page.getByRole('button', { name: /Resume diagram/ }))
  await page.locator('.react-flow__node, .canvas-empty').first().waitFor()
  if ((await page.locator('.react-flow__node').count()) === 0) await s.activate(await libraryExample(page, undefined, s.activate))
  if (s.phone) await resumeIfLanded(page, BLOCK)
  else await page.locator(BLOCK).waitFor()
  // A phone only looks at the diagram until someone asks to draw in it.
  if (s.phone && (await page.getByRole('button', { name: 'Undo', exact: true }).count()) === 0) {
    await s.activate(page.getByRole('button', { name: 'More', exact: true }))
    await s.activate(page.getByRole('button', { name: 'Edit diagram', exact: true }))
  }
}

/** Opens the app in `page` of the session's browser storage, on the example that is kept there or a new one. */
export async function opened(s, page) {
  await page.goto(s.url, { waitUntil: 'load' })
  await settled(s, page)
}

/** One page of the app on a browser storage of its own, with the example open. Nothing of the page may go wrong. */
export async function session(browser, url, phone, run) {
  const engine = browser.browserType().name()
  const context = await browser.newContext({ viewport: phone ? { width: 375, height: 812 } : { width: 1440, height: 900 }, hasTouch: phone, ...(phone && engine !== 'firefox' ? { isMobile: true } : {}) })
  try {
    const page = await context.newPage()
    context.setDefaultTimeout(10_000)
    const wrong = []
    page.on('pageerror', (error) => wrong.push(error.message))
    // The tips of a first visit are put away (src/io/tips.ts), so nothing stands over the canvas.
    await page.addInitScript((tipsKey) => localStorage.getItem(tipsKey) ?? localStorage.setItem(tipsKey, 'put away'), `${KEPT}:tips`)
    const s = { page, context, url, phone, size: phone ? '375 by 812 with touch' : '1440 by 900', activate: (locator) => (phone ? locator.tap() : locator.click()) }
    await opened(s, page)
    await run(s)
    assert.deepEqual(wrong, [], 'the page went wrong')
  } finally {
    await context.close()
  }
}

const panel = (s) => s.page.locator('#inspector-panel')
/** Picks out the Load balancer with the review on show, so the tabs of the panel can be reached. On a phone the review covers the canvas, so it is put away for the tap and brought back. */
async function picked(s) {
  const review = s.page.getByRole('button', { name: 'Review panel', exact: true })
  if (s.phone && (await panel(s).isVisible())) await s.activate(review)
  await s.activate(s.page.locator(BLOCK))
  if (!(await panel(s).isVisible())) await s.activate(review)
}

/** One field of the Load balancer's Properties. */
export async function property(s, label) {
  await picked(s)
  // The diagram also has a Name field. Verify the block was selected on both sides of a reload.
  await s.page.locator(BLOCK + '.selected').waitFor({ state: 'attached' })
  await s.activate(s.page.locator('#tab-properties'))
  return panel(s).getByLabel(label, { exact: true })
}

/** One field of the scenario on show, in the Flows tab of the panel. */
export async function flow(s, label) {
  await picked(s)
  await s.activate(s.page.locator('#tab-flows'))
  return panel(s).getByLabel(label, { exact: true })
}

/** The name of the one layer, added where there is none: the first time the field is opened makes it. */
export async function layerName(s) {
  await picked(s)
  await s.activate(s.page.locator('#tab-properties'))
  // Nothing picked out: the panel shows the diagram's own page.
  await s.page.keyboard.press('Escape')
  const name = panel(s).locator('input[id^="layer-name-"]').first()
  if ((await name.count()) === 0) {
    const fold = panel(s).locator('.form-section__fold').filter({ hasText: 'Layers' })
    if ((await fold.getAttribute('aria-expanded')) !== 'true') await s.activate(fold)
    await s.activate(panel(s).getByRole('button', { name: 'Add a layer', exact: true }).first())
  }
  return name
}

/** The system's purpose, in the sheet the overview opens for it. */
export async function purpose(s) {
  await s.activate(s.page.locator('#topbar-overview'))
  await s.activate(s.page.getByRole('button', { name: /^(Write what it is for|Improve this)$/ }))
  return s.page.locator('[role="dialog"]').getByLabel("The system's purpose, in a sentence")
}

/** The box the open diagram is renamed in from the Library. */
export async function libraryName(s) {
  await s.activate(s.page.locator(s.phone ? 'button.topbar__diagram' : '.topbar__home'))
  await s.activate(s.page.locator('.library__row').getByRole('button', { name: /^Actions for / }).first())
  await s.activate(s.page.getByRole('menuitem', { name: 'Rename' }))
  return s.page.locator('input[id^="library-rename-"]').first()
}

/** The box the diagram at the top of the map is renamed in from its row. */
export async function mapName(s) {
  // The review covers the drawing at this width, and the diagrams sidebar stands hidden until it is asked for.
  if (await panel(s).isVisible()) await s.activate(s.page.getByRole('button', { name: 'Review panel', exact: true }))
  await openDiagrams(s.page)
  const row = s.page.getByRole('treeitem').first()
  await row.hover()
  await s.activate(row.locator('.map-tree__more'))
  await s.activate(s.page.getByRole('menuitem', { name: 'Rename' }))
  return row.locator('input')
}

/** The box a block is renamed in on the canvas, opened with F2 on the block picked out. */
export async function renameBox(s) {
  // The review covers the canvas on a phone.
  if (s.phone && (await panel(s).isVisible())) await s.activate(s.page.getByRole('button', { name: 'Review panel', exact: true }))
  await s.activate(s.page.locator(BLOCK))
  await s.page.locator(BLOCK).focus()
  await s.page.keyboard.press('F2')
  return s.page.locator('#rename-lb1')
}

/** The box a note is written in on the canvas. The first time it is opened the note is added, and it opens for writing. */
export const noteBox = () => {
  let note = null
  return async (s) => {
    if (note === null) {
      await s.activate(s.page.locator('#canvas-add-button'))
      await s.activate(s.page.locator('#quick-add-types'))
      const search = s.page.locator('#quick-add-search')
      await search.waitFor()
      await search.fill('Note')
      await s.activate(s.page.locator('#quick-add-list [role="option"]').first())
      const box = s.page.locator('.note__editor')
      await box.waitFor()
      note = (await box.getAttribute('id')).slice('note-'.length)
      return box
    }
    const block = s.page.locator(`.react-flow__node[data-id="${note}"]`)
    await block.focus()
    await s.page.keyboard.press('F2')
    return s.page.locator('.note__editor')
  }
}

/** The page reloaded. */
export const reloaded = async (s) => {
  await s.page.reload({ waitUntil: 'load' })
  await settled(s, s.page)
}

/** The page going out of sight, as a phone's tab is put in the background: the browser's own event, with the page saying it is hidden while it is read. */
export const outOfSight = (page) =>
  page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))
    delete document.visibilityState
  })

/** The page back in sight, as a tab switched back is. */
const backInSight = (page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
/**
 * A tab switched away and back, as every browser tab switch is on a laptop and every app switch on a phone. No engine hides
 * a page under a run, so the events are made here in a browser's order. The field is told that the focus left, and later
 * that it is back, while it stays the active element of the page.
 */
export const switchedAwayAndBack = async (page) => {
  const tellField = (type) => page.evaluate((type) => document.activeElement.dispatchEvent(new FocusEvent(type, { bubbles: true })), type)
  await tellField('focusout')
  await outOfSight(page)
  await backInSight(page)
  await tellField('focusin')
}
/** Whether the element is what has the focus. */
export const hasFocus = (locator) => locator.evaluate((element) => document.activeElement === element)
/** How many blocks stand on the canvas. */
export const blocksOn = (page) => page.locator('.react-flow__node').count()

/** Waits until the page has written what it keeps, and written nothing more for longer than a save is due, so that no save of its own is still waiting to land. */
export const settledItsSaving = (page) =>
  page.waitForFunction(() => {
    const writes = window.__keptWrites ?? []
    return writes.length > 0 && performance.now() - writes[writes.length - 1] > 700
  }, null, { timeout: 10_000, polling: 100 })

/** Opens the app in `page`, and says what the page showed when it does not open. */
export async function openedOrSaysWhy(s, page) {
  try {
    await opened(s, page)
  } catch (error) {
    const showed = await page.locator('body').innerText().catch(() => 'nothing that could be read')
    throw new Error(`The second tab did not open. It showed: ${showed}`, { cause: error })
  }
}

/** A second tab of the session, opened on the same diagram, with every save of its own already written. */
export async function secondTab(s) {
  const second = await s.context.newPage()
  await second.addInitScript((key) => {
    window.__keptWrites = []
    const set = Storage.prototype.setItem
    Storage.prototype.setItem = function notedSetItem(name, value) {
      if (name === key) window.__keptWrites.push(performance.now())
      set.call(this, name, value)
    }
  }, KEPT)
  await openedOrSaysWhy(s, second)
  await settledItsSaving(second)
  return second
}

/** The first tab renames the diagram, which is written at once, and `second` has it. */
export async function renamedByFirst(s, second, name) {
  const rename = await libraryName(s)
  await rename.fill(name)
  await rename.press('Enter')
  // Polled on a clock and not on animation frames: a tab that is not the selected one may draw no frames.
  await second.waitForFunction(([key, name]) => (localStorage.getItem(key) ?? '').includes(name), [KEPT, name], { timeout: 10_000, polling: 200 })
}
