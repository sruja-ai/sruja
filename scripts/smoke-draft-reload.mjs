/*
 * A check that text still being typed in a field is kept when the page goes away before the field is left (#672).
 * Every field that saves on blur holds what is typed until the field is left, and the save on the way out ends that
 * field first, through its own blur, and then saves. So each kind of field is typed in here, the page is taken away,
 * and the field is opened again to read what it holds. A reload is real in every engine and a close in Chromium. A run
 * can neither hide a page, take its focus away, nor put it in the back/forward cache, so those are made here on the
 * page that stays.
 *
 * Also held here: Escape still puts the old text back, a number that does not read is not saved, a field nobody
 * changed adds no step, one edit is one step back and is taken back after the reload, a tab held apart because
 * another tab saved newer work writes nothing over it, and a browser with no room left has the text on screen still.
 *
 * Run by scripts/smoke-webkit.mjs in the engine `SMOKE_BROWSER` names.
 */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

/** The keys the app keeps under: the diagrams (STORAGE_KEY, src/io/storage.ts) and the steps back of the tab (UNDO_KEY, src/state/undoKeeper.ts). */
const KEPT = 'sruja'
const STEPS = 'sruja:undo'
/** The Load balancer of the example the review opens, by the id the canvas gives it. */
const BLOCK = '.react-flow__node[data-id="lb1"]'

/** What the browser keeps, read straight out of its storage: the whole save as text, and how many steps back the tab keeps. */
const kept = (page) =>
  page.evaluate(
    ([keptKey, stepsKey]) => ({ text: localStorage.getItem(keptKey) ?? '', steps: JSON.parse(sessionStorage.getItem(stepsKey) ?? 'null')?.past.length ?? 0 }),
    [KEPT, STEPS],
  )

/** The drawing of the open diagram as it is kept. What is kept of the moment of a save is left out of the comparison. */
const drawingKept = (text) => {
  const saved = JSON.parse(text)
  return saved.diagrams.find((diagram) => diagram.id === saved.open).model
}

/** Says the block is named `name` on the canvas. */
const says = async (page, name) => assert.match((await page.locator(BLOCK).getAttribute('aria-label')) ?? '', new RegExp(`^${name}, `), `the Load balancer is not named "${name}" on the canvas`)

/** Waits for the example to be on screen and, on a phone, for the page to be drawing in rather than only looking. A page that comes back on the overview is returned to the drawing first. */
async function settled(s, page) {
  // In front, as it is for a person: a tab behind another may be drawn no frames, and a block on the canvas is not
  // on show until it is measured.
  await page.bringToFront()
  await page.locator('.topbar').waitFor()
  await page.locator('.react-flow__node, .canvas-empty, .ovpage').first().waitFor()
  // The page comes back where it was left, and the overview stands in place of the drawing.
  if (await page.locator('.ovpage').isVisible()) await s.activate(page.getByRole('button', { name: /Resume diagram/ }))
  await page.locator('.react-flow__node, .canvas-empty').first().waitFor()
  if ((await page.locator('.react-flow__node').count()) === 0) await s.activate(page.getByRole('button', { name: 'Try a review' }))
  await page.locator(BLOCK).waitFor()
  // A phone only looks at the diagram until someone asks to draw in it.
  if (s.phone && (await page.getByRole('button', { name: 'Undo', exact: true }).count()) === 0) {
    await s.activate(page.getByRole('button', { name: 'More', exact: true }))
    await s.activate(page.getByRole('button', { name: 'Edit diagram', exact: true }))
  }
}

/** Opens the app in `page` of the session's browser storage, on the example that is kept there or a new one. */
async function opened(s, page) {
  await page.goto(s.url, { waitUntil: 'load' })
  await settled(s, page)
}

/** One page of the app on a browser storage of its own, with the example open. Nothing of the page may go wrong. */
async function session(browser, url, phone, run) {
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
async function property(s, label) {
  await picked(s)
  await s.activate(s.page.locator('#tab-properties'))
  return panel(s).getByLabel(label, { exact: true })
}

/** One field of the scenario on show, in the Flows tab of the panel. */
async function flow(s, label) {
  await picked(s)
  await s.activate(s.page.locator('#tab-flows'))
  return panel(s).getByLabel(label, { exact: true })
}

/** The name of the one layer, added where there is none: the first time the field is opened makes it. */
async function layerName(s) {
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

/** The box the open diagram is renamed in from the Library. */
async function libraryName(s) {
  await s.activate(s.page.locator('.topbar__home'))
  await s.activate(s.page.getByRole('button', { name: /^Actions for / }).first())
  await s.activate(s.page.getByRole('menuitem', { name: 'Rename' }))
  return s.page.locator('input[id^="library-rename-"]').first()
}

/** The box the diagram at the top of the map is renamed in from its row. */
async function mapName(s) {
  // The map folds to a rail while the review is on show at this width, and a rail holds no rows.
  if (await panel(s).isVisible()) await s.activate(s.page.getByRole('button', { name: 'Review panel', exact: true }))
  await s.activate(s.page.locator('#palette-tab-map'))
  const row = s.page.getByRole('treeitem').first()
  await row.hover()
  await s.activate(row.locator('.map-tree__more'))
  await s.activate(s.page.getByRole('menuitem', { name: 'Rename' }))
  return row.locator('input')
}

/** The box a block is renamed in on the canvas, opened with F2 on the block picked out. */
async function renameBox(s) {
  await s.activate(s.page.locator(BLOCK))
  await s.page.locator(BLOCK).focus()
  await s.page.keyboard.press('F2')
  return s.page.locator('#rename-lb1')
}

/** The box a note is written in on the canvas. The first time it is opened the note is added, and it opens for writing. */
const noteBox = () => {
  let note = null
  return async (s) => {
    if (note === null) {
      await s.activate(s.page.locator('.palette__button[aria-label="Add Note"]').first())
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

/** The fields a person can be typing in when the page goes away, and the steps that open each one. */
const FIELDS = [
  { said: 'the name in Properties', open: (s) => property(s, 'Name') },
  { said: 'the notes in Properties', open: (s) => property(s, 'Notes') },
  // A number field keeps only what reads as one, so words cannot be what is typed in it.
  { said: 'a number in Properties', open: (s) => property(s, 'Instances'), typed: '9' },
  { said: "the scenario's name", open: (s) => flow(s, 'Name of the scenario') },
  { said: "a step's caption", open: (s) => flow(s, 'Caption of step 1') },
  {
    said: "the system's purpose in the overview",
    open: async (s) => {
      await s.activate(s.page.getByRole('button', { name: s.phone ? 'System overview' : 'Overview', exact: true }))
      await s.activate(s.page.getByRole('button', { name: /^(Write what it is for|Improve this)$/ }))
      return s.page.locator('[role="dialog"]').getByLabel("The system's purpose, in a sentence")
    },
  },
  { said: "the layer's name", open: layerName },
  { said: "the diagram's name in the Library", open: libraryName },
  { said: "the diagram's name in the map", open: mapName },
  { said: 'the rename box of a block on the canvas', open: renameBox },
  { said: 'a note on the canvas', open: noteBox() },
]
/** The ones a phone has room for, which are the kinds the rest are made of. */
const ON_A_PHONE = ['the name in Properties', 'the notes in Properties', 'a number in Properties', "the system's purpose in the overview"]

/** The page reloaded. */
const reloaded = async (s) => {
  await s.page.reload({ waitUntil: 'load' })
  await settled(s, s.page)
}

/** The page going out of sight, as a phone's tab is put in the background: the browser's own event, with the page saying it is hidden while it is read. */
const outOfSight = (page) =>
  page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))
    delete document.visibilityState
  })

/** Types in `field`, takes the page away as `away` says, opens the field again and reads what it holds. A step that fails is said with its field. */
async function typedWhen(browser, url, phone, field, away, how) {
  await session(browser, url, phone, async (s) => {
    const typed = field.typed ?? `Kept ${how}`
    try {
      await (await field.open(s)).fill(typed)
      await away(s)
      const back = await field.open(s)
      assert.equal(await back.inputValue(), typed, `${field.said} was not kept`)
    } catch (error) {
      throw new Error(`${s.size}: ${field.said}, typed in and the page ${how}: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`, { cause: error })
    }
  })
}

/** Every field at the size of a laptop, and the ones a phone has room for, each typed in and then reloaded. */
async function acrossReloads(browser, url) {
  for (const phone of [false, true]) {
    const fields = phone ? FIELDS.filter((field) => ON_A_PHONE.includes(field.said)) : FIELDS
    for (const field of fields) await typedWhen(browser, url, phone, field, reloaded, 'reloaded')
  }
}

/**
 * The page going away while the browser no longer tells a field it lost the focus. WebKit sends no focus events to a
 * page that is not the focused one, as a tab put out of sight no longer is. A run cannot take a page's focus away for
 * real, so the blur of the field is made to move the focus on in silence, and the page is then told it goes away.
 */
const goingAwayUnfocused = (page) =>
  page.evaluate(() => {
    Object.defineProperty(document.activeElement, 'blur', { configurable: true, value: () => undefined })
    window.dispatchEvent(new PageTransitionEvent('pagehide'))
  })

/** The name typed in and the page taken away with nothing reloaded: what is kept is read at once. Returns whether a tab was closed for real. */
async function goneWithoutReload(browser, url) {
  for (const phone of [false, true]) {
    await session(browser, url, phone, async (s) => {
      const name = await property(s, 'Name')
      await name.fill('Kept out of sight')
      await outOfSight(s.page)
      assert((await kept(s.page)).text.includes('Kept out of sight'), `${s.size}: the name was not kept when the page went out of sight`)
      assert.equal(await name.inputValue(), 'Kept out of sight', `${s.size}: the field does not hold its text after the page was put out of sight`)
      await says(s.page, 'Kept out of sight')
    })
  }
  await session(browser, url, false, async (s) => {
    await (await property(s, 'Name')).fill('Kept though no longer focused')
    await goingAwayUnfocused(s.page)
    assert((await kept(s.page)).text.includes('Kept though no longer focused'), 'the name was not kept when the page went away unfocused')
    await says(s.page, 'Kept though no longer focused')
  })
  // Only Chromium tells a closed page, and tells it whole: the run's WebKit ends the page while pagehide is still
  // being read, and its Firefox tells the page nothing at all.
  if (browser.browserType().name() !== 'chromium') return false
  await session(browser, url, false, async (s) => {
    const other = await s.context.newPage()
    await opened(s, other)
    await (await property({ ...s, page: other }, 'Name')).fill('Kept on closing')
    await other.close()
    assert((await kept(s.page)).text.includes('Kept on closing'), 'the name typed in the tab that was closed was not kept')
    await reloaded(s)
    await says(s.page, 'Kept on closing')
  })
  return true
}

/** What must still hold of the field's own rules when the page goes away. */
async function rules(browser, url) {
  // Escape puts the old text back.
  await session(browser, url, false, async (s) => {
    const before = (await kept(s.page)).steps
    const name = await property(s, 'Name')
    await name.fill('Kept despite Escape')
    await name.press('Escape')
    await reloaded(s)
    assert.equal(await (await property(s, 'Name')).inputValue(), 'Load balancer', 'the name was saved although Escape put the old one back')
    assert.equal((await kept(s.page)).steps, before, 'a name that Escape put back left a step back')
  })
  // A number that does not read is not saved.
  await session(browser, url, false, async (s) => {
    const before = (await kept(s.page)).steps
    await (await property(s, 'Instances')).fill('not a number')
    await reloaded(s)
    assert.equal(await (await property(s, 'Instances')).inputValue(), '2', 'a number that does not read was saved')
    assert.equal((await kept(s.page)).steps, before, 'a number that does not read left a step back')
  })
  // A field nobody changed writes nothing.
  await session(browser, url, false, async (s) => {
    const before = await kept(s.page)
    await (await property(s, 'Name')).click()
    await reloaded(s)
    const after = await kept(s.page)
    assert.deepEqual(drawingKept(after.text), drawingKept(before.text), 'going away with the name only clicked in changed what is kept')
    assert.equal(after.steps, before.steps, 'going away with the name only clicked in left a step back')
  })
  // One edit is one step back, and it is still there after the reload.
  await session(browser, url, false, async (s) => {
    const before = (await kept(s.page)).steps
    await (await property(s, 'Name')).fill('Kept as one step')
    await reloaded(s)
    assert.equal((await kept(s.page)).steps, before + 1, 'the one name typed in is not one step back after the reload')
    await says(s.page, 'Kept as one step')
    await s.activate(s.page.getByRole('button', { name: 'Undo', exact: true }))
    await says(s.page, 'Load balancer')
    await s.activate(s.page.getByRole('button', { name: 'Redo', exact: true }))
    await says(s.page, 'Kept as one step')
  })
}

/** Two tabs on one diagram: the one held apart because the other saved newer work types a name and goes away, and writes nothing over it. */
async function heldApart(browser, url) {
  await session(browser, url, false, async (s) => {
    const second = await s.context.newPage()
    await opened(s, second)
    const theirs = { ...s, page: second }
    const card = second.getByText(/was saved in another tab while you were working on it/)
    // The first tab's rename is written at once, without anything of the second tab's.
    const rename = await libraryName(s)
    await rename.fill('Kept by the first tab')
    await rename.press('Enter')
    // Polled on a clock and not on animation frames: a tab that is not the selected one may draw no frames.
    await second.waitForFunction((key) => (localStorage.getItem(key) ?? '').includes('Kept by the first tab'), KEPT, { timeout: 10_000, polling: 200 })
    // The second tab then saves, as it does when it goes out of sight: its save asks before it writes, finds the newer
    // work, and the tab is held apart.
    await outOfSight(second)
    await card.waitFor({ timeout: 10_000 })
    // The card's own way out puts it away, so the page behind it can be typed in.
    const offered = second.waitForEvent('download', { timeout: 10_000 })
    await second.locator('.dialog').getByRole('button', { name: 'Download it' }).click()
    await offered
    await (await property(theirs, 'Name')).fill('Kept by the second tab')
    await reloaded(theirs)

    assert((await kept(second)).text.includes('Kept by the first tab'), 'the first tab\u2019s rename is not what is kept')
    assert(!(await kept(second)).text.includes('Kept by the second tab'), 'the tab that fell behind wrote its typed name over what the first tab kept')
    await says(second, 'Load balancer')
  })
}

/** A browser with no room left, as one has when its storage fills up under a long session: the text is still on screen when the page goes out of sight, and the way out carries it. */
async function fullStorage(browser, url) {
  await session(browser, url, false, async (s) => {
    await s.page.evaluate((key) => {
      const set = Storage.prototype.setItem
      Storage.prototype.setItem = function setWhenFull(name, value) {
        if (name === key) throw new DOMException('The storage is full.', 'QuotaExceededError')
        set.call(this, name, value)
      }
    }, KEPT)
    const name = await property(s, 'Name')
    await name.fill('Kept nowhere but on screen')
    await outOfSight(s.page)
    await says(s.page, 'Kept nowhere but on screen')
    const told = s.page.getByRole('region', { name: 'Messages' }).locator('.toast').filter({ hasText: 'could not save the diagram' })
    await told.waitFor()
    const offered = s.page.waitForEvent('download')
    await told.getByRole('button', { name: 'Download it' }).click()
    const handed = JSON.parse(await readFile(await (await offered).path(), 'utf8'))
    assert(handed.nodes.some((node) => node.name === 'Kept nowhere but on screen'), 'the way out did not carry the typed name')
  })
}

/**
 * The page put in the back/forward cache and brought back, as when someone goes to another page and returns with Back:
 * the same page stays alive, told first that it goes away and then that it is back. No engine keeps that cache under
 * a run, so the two events are made here.
 */
const backFromCache = (page) =>
  page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }))
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
  })

/** The name typed in and the page brought back from the back/forward cache: the text is kept at once, and the page goes on saving what is typed after it. */
async function backAndForward(browser, url) {
  await session(browser, url, false, async (s) => {
    await (await property(s, 'Name')).fill('Kept on the way back')
    await backFromCache(s.page)
    assert((await kept(s.page)).text.includes('Kept on the way back'), 'the name was not kept when the page went into the back/forward cache')
    await says(s.page, 'Kept on the way back')
    await (await property(s, 'Name')).fill('Kept after coming back')
    await reloaded(s)
    await says(s.page, 'Kept after coming back')
  })
}

export async function checkDraftReload(browser, url) {
  await acrossReloads(browser, url)
  const closed = await goneWithoutReload(browser, url)
  await rules(browser, url)
  await heldApart(browser, url)
  await fullStorage(browser, url)
  await backAndForward(browser, url)
  const engine = { chromium: 'Chromium', firefox: 'Firefox', webkit: 'WebKit' }[browser.browserType().name()]
  const walked = ['reloaded', 'put out of sight', 'taken away unfocused', ...(closed ? ['closed'] : []), 'brought back from the back/forward cache'].join(', ')
  process.stdout.write(`Text being typed: kept when the page was ${walked}, in ${engine} at 1440 and 375.\n`)
}
