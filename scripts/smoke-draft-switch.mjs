/*
 * A check that going out of sight leaves the person where they were (#672). After a tab is switched away and back, the
 * field still has the focus, typing goes on in it, Backspace edits the text and removes no block, and Escape still
 * closes an open dialog. And two tabs on one diagram: the one held apart because the other saved newer work writes
 * nothing over it, and the one that only looked is not held apart by going out of sight.
 *
 * A run cannot switch tabs for real: no engine hides a page under it. The two events are made on the page that stays.
 *
 * Run from smoke-draft-reload.mjs.
 */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { BLOCK, KEPT, blocksOn, hasFocus, kept, libraryName, mapName, noteBox, opened, outOfSight, property, purpose, renameBox, reloaded, says, session, switchedAwayAndBack } from './smoke-draft-page.mjs'

/**
 * What must hold after a tab is switched away and back: the field still has the focus, typing goes on in it, and
 * Backspace edits the text and removes no block. The block count is read once the field is left by `leave` (Tab, where
 * nothing else is given) and the canvas is on show. `steps` is how many steps back the walk leaves in the diagram:
 * one for the text typed, two for a note (it is added, then written), and none for a diagram's own name.
 */
async function keepsItsPlace(browser, url, phone, said, open, { steps = 1, leave } = {}) {
  await session(browser, url, phone, async (s) => {
    const before = (await kept(s.page)).steps
    const field = await open(s)
    // The blocks on show once the field is open: a note is added by opening its field. Where the overview stands in
    // place of the drawing there are none, and the blocks kept are what the canvas must show on return.
    const shown = await blocksOn(s.page)
    const drawn = shown > 0 ? shown : (await kept(s.page)).nodes
    await field.fill('Triage Desk')
    await switchedAwayAndBack(s.page)
    assert.equal(await hasFocus(field), true, `${s.size}: ${said} lost the focus across the switch`)
    await s.page.keyboard.type('!')
    assert.equal(await field.inputValue(), 'Triage Desk!', `${s.size}: typing did not go on in ${said} after the switch`)
    await s.page.keyboard.press('Backspace')
    assert.equal(await field.inputValue(), 'Triage Desk', `${s.size}: Backspace did not edit ${said} after the switch`)
    if (await s.page.locator(BLOCK).count()) assert.equal(await blocksOn(s.page), drawn, `${s.size}: Backspace in ${said} removed a block after the switch`)
    // Left for real after that: leaving the field adds no step of its own.
    await (leave ? leave(s) : field.press('Tab'))
    assert.equal(await blocksOn(s.page), drawn, `${s.size}: Backspace in ${said} removed a block after the switch`)
    assert.equal((await kept(s.page)).steps, before + steps, `${s.size}: ${said} across the switch did not leave ${steps} step${steps === 1 ? '' : 's'} back and no more`)
    assert((await kept(s.page)).text.includes('Triage Desk'), `${s.size}: what was typed in ${said} before the switch was not kept`)
  })
}

/** Leaves the purpose sheet with Escape, which still closes it, and returns from the overview to the drawing. */
async function leavePurpose(s) {
  await s.page.keyboard.press('Escape')
  assert.equal(await s.page.locator('[role="dialog"]').count(), 0, `${s.size}: Escape no longer closes the dialog after the switch`)
  await s.activate(s.page.getByRole('button', { name: /Resume diagram/ }))
}

/** Escape after a box was kept open across the switch closes it as before, discards only what was typed after the return, and adds no step. */
async function escapeAfterSwitching(browser, url, said, open, { steps = 1, opensSelected = true, onClosed }) {
  await session(browser, url, false, async (s) => {
    const before = (await kept(s.page)).steps
    const field = await open(s)
    if (opensSelected) assert.equal(await field.evaluate(box => box.value !== '' && box.selectionStart === 0 && box.selectionEnd === box.value.length), true, `${said} did not open with the whole name selected`)
    await field.fill('Triage Desk')
    await switchedAwayAndBack(s.page)
    await s.page.keyboard.type(' and more')
    assert.equal(await field.inputValue(), 'Triage Desk and more', `${said} did not go on taking text after the switch`)

    await s.page.keyboard.press('Escape')
    await field.waitFor({ state: 'detached' })

    assert.equal((await kept(s.page)).steps, before + steps, `${said}: Escape after the switch added an undo step`)
    const saved = (await kept(s.page)).text
    assert(saved.includes('Triage Desk'), `${said}: Escape brought back the old text instead of keeping what the switch saved`)
    assert(!saved.includes('Triage Desk and more'), `${said}: Escape did not discard the text typed after the return`)
    await onClosed(s)
  })
}

/** The open diagram's name as currently stored. */
const openDiagramName = async (page) => {
  const saved = JSON.parse((await kept(page)).text)
  return saved.diagrams?.find((diagram) => diagram.id === saved.open)?.name
}

/** Escape on a diagram's name box after a tab switch restores the name the box opened with and adds no undo step. */
async function escapeRestoresDiagramName(browser, url, said, open, onClosed, { phone = false } = {}) {
  await session(browser, url, phone, async (s) => {
    const before = (await kept(s.page)).steps
    const field = await open(s)
    const original = await field.inputValue()
    assert.equal(await field.evaluate(box => box.value !== '' && box.selectionStart === 0 && box.selectionEnd === box.value.length), true, `${s.size}: ${said} did not open with the whole name selected`)
    await field.fill('Triage Desk')
    await switchedAwayAndBack(s.page)
    assert.equal(await openDiagramName(s.page), 'Triage Desk', `${s.size}: ${said}: switching tabs did not save what was typed`)
    await s.page.keyboard.type(' and more')
    assert.equal(await field.inputValue(), 'Triage Desk and more', `${s.size}: ${said} did not go on taking text after the switch`)

    await s.page.keyboard.press('Escape')
    await field.waitFor({ state: 'detached' })

    assert.equal((await kept(s.page)).steps, before, `${s.size}: ${said}: Escape after the switch added an undo step`)
    assert.equal(await openDiagramName(s.page), original, `${s.size}: ${said}: Escape did not bring back "${original}"`)
    await onClosed(s, original)
  })
}

/** Escape on a diagram's name box after another tab renamed the diagram keeps the other tab's newer name. */
async function escapeKeepsOtherTabDiagramName(browser, url, said, open) {
  await session(browser, url, false, async (s) => {
    const second = await secondTab(s)
    const theirs = { ...s, page: second }
    const field = await open(theirs)
    await field.fill('Triage Desk')
    await switchedAwayAndBack(second)
    await s.page.waitForFunction((key) => (localStorage.getItem(key) ?? '').includes('Triage Desk'), KEPT, { timeout: 10_000, polling: 200 })

    // Reload the first tab so it picks up the name saved by the switch before writing its own newer name.
    await reloaded(s)
    await renamedByFirst(s, second, 'Kept by the first tab')
    await second.bringToFront()
    await field.waitFor({ state: 'visible' })
    assert.equal(await hasFocus(field), true, `${said}: the rename box lost focus before Escape`)
    await second.keyboard.press('Escape')
    await field.waitFor({ state: 'detached' })

    assert.equal(await openDiagramName(second), 'Kept by the first tab', `${said}: Escape overwrote the newer name from another tab`)
  })
}

/** Every place a person is left after a tab is switched away and back, at both sizes where it can be reached. */
async function backAfterSwitching(browser, url) {
  for (const phone of [false, true]) {
    await keepsItsPlace(browser, url, phone, 'the name in Properties', (s) => property(s, 'Name'))
    await keepsItsPlace(browser, url, phone, "the system's purpose in the overview", purpose, { leave: leavePurpose })
    await keepsItsPlace(browser, url, phone, 'the rename box of a block on the canvas', renameBox)
    await keepsItsPlace(browser, url, phone, "the diagram's name in the Library", libraryName, { steps: 0 })
  }
  for (const [said, open, steps] of [
    ['a note on the canvas', noteBox(), 2],
    ["the diagram's name in the map", mapName, 0],
  ]) {
    await keepsItsPlace(browser, url, false, said, open, { steps })
  }
  await escapeAfterSwitching(browser, url, 'the rename box of a block on the canvas', renameBox, { onClosed: (s) => says(s.page, 'Triage Desk') })
  await escapeAfterSwitching(browser, url, 'a note on the canvas', noteBox(), {
    steps: 2,
    opensSelected: false,
    onClosed: (s) => s.page.locator('.react-flow__node').filter({ hasText: 'Triage Desk' }).waitFor(),
  })
  for (const phone of [false, true]) {
    await escapeRestoresDiagramName(browser, url, "the diagram's name in the Library", libraryName, (s, original) => s.page.getByRole('button', { name: `Actions for ${original}`, exact: true }).waitFor(), { phone })
  }
  await escapeRestoresDiagramName(browser, url, "the diagram's name in the map", mapName, (s, original) => s.page.getByRole('treeitem').filter({ hasText: original }).first().waitFor())
  await escapeKeepsOtherTabDiagramName(browser, url, "the diagram's name in the Library", libraryName)
  await escapeKeepsOtherTabDiagramName(browser, url, "the diagram's name in the map", mapName)
}

/** Waits until the page has written what it keeps, and written nothing more for longer than a save is due, so that no save of its own is still waiting to land. */
const settledItsSaving = (page) =>
  page.waitForFunction(() => {
    const writes = window.__keptWrites ?? []
    return writes.length > 0 && performance.now() - writes[writes.length - 1] > 700
  }, null, { timeout: 10_000, polling: 100 })

/** Opens the app in `page`, and says what the page showed when it does not open. */
async function openedOrSaysWhy(s, page) {
  try {
    await opened(s, page)
  } catch (error) {
    const showed = await page.locator('body').innerText().catch(() => 'nothing that could be read')
    throw new Error(`The second tab did not open. It showed: ${showed}`, { cause: error })
  }
}

/** A second tab of the session, opened on the same diagram, with every save of its own already written. */
async function secondTab(s) {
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
async function renamedByFirst(s, second, name) {
  const rename = await libraryName(s)
  await rename.fill(name)
  await rename.press('Enter')
  // Polled on a clock and not on animation frames: a tab that is not the selected one may draw no frames.
  await second.waitForFunction(([key, name]) => (localStorage.getItem(key) ?? '').includes(name), [KEPT, name], { timeout: 10_000, polling: 200 })
}

/** Two tabs on one diagram: the second types a name, the first renames the diagram, and the second goes out of sight. Its save asks before it writes, the tab is held apart, and what it reloads to is the first tab's work. */
async function heldApart(browser, url) {
  await session(browser, url, false, async (s) => {
    const second = await secondTab(s)
    const theirs = { ...s, page: second }
    await (await property(theirs, 'Name')).fill('Kept by the second tab')
    await renamedByFirst(s, second, 'Kept by the first tab')
    await outOfSight(second)
    await second.getByText(/was saved in another tab while you were working on it/).waitFor({ timeout: 10_000 })
    // The card's own way out puts it away, so the page behind it can be reloaded.
    const offered = second.waitForEvent('download', { timeout: 10_000 })
    await second.locator('.dialog').getByRole('button', { name: 'Download it' }).click()
    await offered
    await reloaded(theirs)

    assert((await kept(second)).text.includes('Kept by the first tab'), 'the first tab\u2019s rename is not what is kept')
    assert(!(await kept(second)).text.includes('Kept by the second tab'), 'the tab that fell behind wrote its typed name over what the first tab kept')
    await says(second, 'Load balancer')
  })
}

/** The second tab saves a block, then the first renames another and saves. After a reload the second tab has no step back from before it: Undo changes nothing the first tab saved, and takes back only what is drawn after the reload. */
async function undoAfterNewerSave(browser, url) {
  await session(browser, url, false, async (s) => {
    const second = await secondTab(s)
    const addDatabase = () => second.locator('.palette__button[aria-label="Add Database"]').first().click()
    const undo = () => second.keyboard.press('ControlOrMeta+z')
    await second.bringToFront()
    const before = (await kept(second)).nodes
    await addDatabase()
    await second.waitForFunction(([key, count]) => JSON.parse(localStorage.getItem(key) ?? '{}').diagrams?.some((one) => one.model.nodes.length === count), [KEPT, before + 1], { timeout: 10_000, polling: 100 })
    await reloaded(s)
    const name = await property(s, 'Name')
    await name.fill('Renamed by the first tab')
    await name.press('Tab')
    await second.waitForFunction((key) => (localStorage.getItem(key) ?? '').includes('Renamed by the first tab'), KEPT, { timeout: 10_000, polling: 200 })
    const saved = before + 1
    await second.bringToFront()
    await reloaded({ ...s, page: second })
    await undo()
    await second.waitForTimeout(600)
    assert((await kept(second)).text.includes('Renamed by the first tab'), 'Undo after a reload took back what the first tab saved')
    assert.equal((await kept(second)).nodes, saved, 'Undo after a reload changed the blocks the first tab saved')
    await says(second, 'Renamed by the first tab')

    await addDatabase()
    await second.waitForTimeout(600)
    assert.equal((await kept(second)).nodes, saved + 1, 'an edit after the reload was not saved')
    await undo()
    await second.waitForTimeout(600)
    assert.equal((await kept(second)).nodes, saved, 'Undo did not take back an edit made after the reload')
  })
}

/** The second tab is reloaded while a name is still being typed, after the first saved a block. The first tab's work stands, and the second says after the reload that its change was not kept, and hands it over as a file until it is answered. A later version does not take its place. A tab that only looked is told nothing. */
async function typedWhenReloaded(browser, url, phone) {
  await session(browser, url, phone, async (s) => {
    const second = await secondTab(s)
    const theirs = { ...s, page: second }
    const offer = second.locator('.toast').filter({ hasText: 'was not kept' })
    const before = (await kept(s.page)).nodes
    const firstAddsBlock = async (count) => {
      await s.page.bringToFront()
      await s.page.evaluate(() => document.activeElement?.blur())
      await s.page.keyboard.press('ControlOrMeta+a')
      await s.page.keyboard.press('ControlOrMeta+d')
      await second.waitForFunction(([key, from]) => JSON.parse(localStorage.getItem(key) ?? '{}').diagrams?.some((one) => one.model.nodes.length > from), [KEPT, count], { timeout: 10_000, polling: 100 })
    }
    await second.bringToFront()
    await (await property(theirs, 'Name')).fill('Typed in the second tab')
    await firstAddsBlock(before)
    const saved = (await kept(s.page)).nodes
    await reloaded(theirs)
    await offer.waitFor()
    await reloaded(theirs)
    await offer.waitFor()
    assert.equal((await kept(second)).nodes, saved, `${s.size}: the first tab's block is not what is kept`)
    assert(!(await kept(second)).text.includes('Typed in the second tab'), `${s.size}: the second tab wrote over what the first saved`)

    // A second change is refused before the first message is answered. Both are offered, the newest first.
    // The first tab's copy lies over the block, so it is picked with the keys.
    const withKeys = { ...theirs, activate: (locator) => locator.press('Enter') }
    await (await property(withKeys, 'Name')).fill('Typed again')
    await firstAddsBlock(saved)
    const savedAgain = (await kept(s.page)).nodes
    await reloaded(theirs)
    for (const [typed, nodes] of [['Typed again', saved], ['Typed in the second tab', before]]) {
      const offered = second.waitForEvent('download', { timeout: 10_000 })
      await s.activate(offer.getByRole('button', { name: 'Download it' }))
      const file = await readFile(await (await offered).path(), 'utf8')
      assert(file.includes(typed), `${s.size}: the download does not carry "${typed}"`)
      assert.equal(JSON.parse(file).nodes.length, nodes, `${s.size}: the download is not the version with "${typed}"`)
    }
    await reloaded(theirs)
    await second.waitForTimeout(500)
    assert.equal(await offer.count(), 0, `${s.size}: the version was offered again after it was downloaded`)

    await firstAddsBlock(savedAgain)
    await reloaded(theirs)
    await second.waitForTimeout(500)
    assert.equal(await offer.count(), 0, `${s.size}: a tab that only looked was told its change was not kept`)
  })
}

/** Two tabs on one diagram: the second only looked, the first renamed the diagram, and the second goes out of sight. It has nothing of its own to save, so it is not held apart and no card stands over it. */
async function lookedAndLeftAlone(browser, url) {
  await session(browser, url, false, async (s) => {
    const second = await secondTab(s)
    await renamedByFirst(s, second, 'Kept by the first tab')
    // What the other tab saved is told as it happens, before the page goes out of sight.
    await second.waitForTimeout(600)
    await outOfSight(second)
    await second.waitForTimeout(600)
    assert.equal(await second.locator('.dialog').count(), 0, 'a tab that only looked was held apart by going out of sight')
    assert((await kept(second)).text.includes('Kept by the first tab'), 'the first tab\u2019s rename is not what is kept')
  })
}

/** The second tab's first save can hold the same diagram with its keys in another order. That is no newer work, so the first tab's next edit is saved and no card stands over it. */
async function editedAfterSecondOpened(browser, url) {
  await session(browser, url, false, async (s) => {
    const before = (await kept(s.page)).nodes
    await secondTab(s)
    await s.page.bringToFront()
    await s.page.locator('.palette__button[aria-label="Add Database"]').first().click()
    await s.page.waitForTimeout(700)
    assert.equal((await kept(s.page)).nodes, before + 1, 'the block added in the first tab was not saved after a second tab opened the same diagram')
    assert.equal(await s.page.locator('.dialog').count(), 0, 'the first tab was held apart though the second changed nothing')
  })
}

/** The first tab renames the diagram while the second is still opening: the second opens it as the first saved it. */
async function savedWhileOpening(browser, url) {
  await session(browser, url, false, async (s) => {
    const second = await s.context.newPage()
    const held = Promise.withResolvers()
    const asked = Promise.withResolvers()
    // The saved diagrams are read before the file that checks them is fetched, so holding it keeps the page between the two reads.
    await second.route('**/assets/schema-*.js', async (route) => {
      asked.resolve()
      await held.promise
      await route.continue()
    })
    const opening = openedOrSaysWhy(s, second)
    const first = await Promise.race([asked.promise.then(() => 'checker'), opening.then(() => 'page')])
    assert.equal(first, 'checker', 'the page opened without asking for the checker, so no save landed between its two reads')
    await s.page.bringToFront()
    await renamedByFirst(s, second, 'Renamed while opening')
    await second.bringToFront()
    held.resolve()
    await opening
    await second.locator('.topbar').getByText('Renamed while opening').first().waitFor()
    assert((await kept(second)).text.includes('Renamed while opening'), 'the tab that was opening wrote over what the first tab saved')
  })
}

/** A save that changes at every read, as when another tab never stops saving: the page says so, does not blame the connection, and writes nothing. */
async function savesKeepChanging(browser, url) {
  for (const phone of [false, true]) {
    await session(browser, url, phone, async (s) => {
      const second = await s.context.newPage()
      await second.addInitScript((key) => {
        const get = Storage.prototype.getItem
        let reads = 0
        Storage.prototype.getItem = function changingGetItem(name) {
          const value = get.call(this, name)
          return name === key && value !== null ? value + ' '.repeat(++reads) : value
        }
        // Counted here and not read back from storage: the first tab may still be saving.
        window.__keptWrites = 0
        const set = Storage.prototype.setItem
        Storage.prototype.setItem = function countedSetItem(name, value) {
          if (name === key) window.__keptWrites += 1
          set.call(this, name, value)
        }
      }, KEPT)
      await second.goto(url)
      const alert = second.getByRole('alert').filter({ hasText: 'being saved in another tab' })
      await alert.waitFor()
      assert(!(await alert.innerText()).includes('connection'), 'the message blames the connection')
      const box = await alert.getByRole('button', { name: 'Reload' }).boundingBox()
      const { width, height } = second.viewportSize()
      assert(box && box.x >= 0 && box.x + box.width <= width && box.y + box.height <= height, `${s.size}: Reload stands outside the window`)
      await outOfSight(second)
      await second.waitForTimeout(600)
      assert.equal(await second.evaluate(() => window.__keptWrites), 0, `${s.size}: a page that did not open wrote over what is kept`)
    })
  }
}

/** A field left for real, with the page then hidden before the delayed save can run: the edit is read straight back out of storage. */
async function finishedEditBeforeDelay(browser, url) {
  await session(browser, url, false, async (s) => {
    const name = 'Finished just before hiding'
    const field = await property(s, 'Name')
    await field.fill(name)
    const written = await field.evaluate((element, key) => {
      // One page task: the real blur and the hidden event run with no clock in between, so a 400 ms save cannot fire here.
      element.blur()
      const before = localStorage.getItem(key) ?? ''
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
      document.dispatchEvent(new Event('visibilitychange'))
      const after = localStorage.getItem(key) ?? ''
      delete document.visibilityState
      return { before, after }
    }, KEPT)
    assert(!written.before.includes(name), 'the delayed save ran before the check, so this did not exercise hiding first')
    assert(written.after.includes(name), 'a finished edit waiting for its delayed save was not kept when the page went out of sight')
  })
}

/** The switch and two-tab walks, for smoke-draft-reload.mjs. */
export async function checkDraftSwitch(browser, url) {
  await backAfterSwitching(browser, url)
  await finishedEditBeforeDelay(browser, url)
  await editedAfterSecondOpened(browser, url)
  await savedWhileOpening(browser, url)
  await savesKeepChanging(browser, url)
  await heldApart(browser, url)
  await undoAfterNewerSave(browser, url)
  for (const phone of [false, true]) await typedWhenReloaded(browser, url, phone)
  await lookedAndLeftAlone(browser, url)
}
