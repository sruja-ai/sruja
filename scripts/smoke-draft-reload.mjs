/*
 * A check that text still being typed in a field is kept when the page goes away before the field is left (#672).
 * Every field that saves on blur holds what is typed until the field is left, and the save on the way out ends that
 * field first, by telling it the focus left, and then saves. So each kind of field is typed in here, the page is taken
 * away, and the field is opened again to read what it holds. A reload is real in every engine and a close in Chromium.
 * A run can neither hide a page nor put it in the back/forward cache, so those are made here on the page that stays.
 *
 * Going out of sight must also leave the person where they were: after a tab is switched away and back, the field
 * still has the focus, typing goes on in it, Backspace edits the text and removes no block, and Escape still closes an
 * open dialog. A tab that only looked saves nothing when it goes out of sight, so it is not held apart.
 *
 * Also held here: Escape still puts the old text back, a number that does not read is not saved, a field nobody
 * changed adds no step, one edit is one step back and is taken back after the reload, a tab held apart because
 * another tab saved newer work writes nothing over it, and a browser with no room left has the text on screen still.
 *
 * The page each walk stands on, and the way to each field, is in smoke-draft-page.mjs. The walks about being left
 * where one was across a switch away and back, and about two tabs, are in smoke-draft-switch.mjs.
 *
 * Run by scripts/smoke-webkit.mjs in the engine `SMOKE_BROWSER` names.
 */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { KEPT, flow, kept, layerName, libraryName, mapName, noteBox, opened, outOfSight, property, purpose, renameBox, reloaded, says, session } from './smoke-draft-page.mjs'
import { checkDraftSwitch } from './smoke-draft-switch.mjs'

/** The drawing of the open diagram as it is kept. What is kept of the moment of a save is left out of the comparison. */
const drawingKept = (text) => {
  const saved = JSON.parse(text)
  return saved.diagrams.find((diagram) => diagram.id === saved.open).model
}

/** The fields a person can be typing in when the page goes away, and the steps that open each one. */
const FIELDS = [
  { said: 'the name in Properties', open: (s) => property(s, 'Name') },
  { said: 'the notes in Properties', open: (s) => property(s, 'Notes') },
  // A number field keeps only what reads as one, so words cannot be what is typed in it.
  { said: 'a number in Properties', open: (s) => property(s, 'Instances'), typed: '9' },
  { said: "the scenario's name", open: (s) => flow(s, 'Name of the scenario') },
  { said: "a step's caption", open: (s) => flow(s, 'Caption of step 1') },
  { said: "the system's purpose in the overview", open: purpose },
  { said: "the layer's name", open: layerName },
  { said: "the diagram's name in the Library", open: libraryName },
  { said: "the diagram's name in the map", open: mapName },
  { said: 'the rename box of a block on the canvas', open: renameBox },
  { said: 'a note on the canvas', open: noteBox() },
]
/** The ones a phone has room for, which are the kinds the rest are made of. */
const ON_A_PHONE = ['the name in Properties', 'the notes in Properties', 'a number in Properties', "the system's purpose in the overview"]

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
  await checkDraftSwitch(browser, url)
  await rules(browser, url)
  await fullStorage(browser, url)
  await backAndForward(browser, url)
  const engine = { chromium: 'Chromium', firefox: 'Firefox', webkit: 'WebKit' }[browser.browserType().name()]
  const walked = ['reloaded', 'put out of sight', ...(closed ? ['closed'] : []), 'brought back from the back/forward cache'].join(', ')
  process.stdout.write(`Text being typed: kept when the page was ${walked}, and the place kept across a switch away and back (told by hand: no engine hides a page under a run), in ${engine} at 1440 and 375.\n`)
}
