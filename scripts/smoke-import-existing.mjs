import assert from 'node:assert/strict'
import { resumeIfLanded } from './smoke-landing.mjs'
import { readFile } from 'node:fs/promises'

/*
 * "Import existing system" stands on the first screen of a desktop and of a phone (issue #863), and from it a Sruja
 * file, a Mermaid flowchart and a docker-compose file are each opened without a menu being searched. A file or a
 * flowchart that cannot be read is said in the sheet and corrected there, and leaving the sheet changes nothing that
 * was kept. The desktop is walked with the keyboard and the phone with a finger, each from storage that holds nothing.
 *
 * It is a look at the surface and not a test of behaviour: those are the unit tests.
 */

/** What a finger can be counted on to hit, on a side. */
const TARGET = 44

/** A flowchart with two boxes, in Mermaid's words. */
const FLOWCHART = ['flowchart LR', '  gate[API gateway]', '  db[Orders DB]', '  gate --> db'].join('\n')
/** A docker-compose file the deployed reader knows: a proxy, an API behind it, and a store behind that. */
const COMPOSE = [
  'services:',
  '  proxy:',
  '    image: nginx:1.27-alpine',
  '    depends_on:',
  '      - api',
  '  api:',
  '    build: ./api',
  '    depends_on:',
  '      - postgres',
  '  postgres:',
  '    image: postgres:16-alpine',
].join('\n')

/** Whether a control stands inside the window with nothing over it, so a press would land on it. Playwright would otherwise scroll it into view first, and hide that. */
const uncovered = (locator) =>
  locator.evaluate((element) => {
    const box = element.getBoundingClientRect()
    const over = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
    return box.width > 0 && box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight && (over === element || element.contains(over))
  })

/** Whether a control can be brought into the window with nothing over it. In a window too short for the whole sheet, that is what reaching it means. */
const reachable = async (locator) => {
  await locator.scrollIntoViewIfNeeded()
  return uncovered(locator)
}

/** Every control of a dialog with how wide and how tall it stands on screen. */
const targets = (dialog) =>
  dialog.locator(':is(button, [role="tab"], input:not([type="file"]), textarea, select)').evaluateAll((elements) =>
    elements
      .filter((element) => element.getBoundingClientRect().width > 0)
      .map((element) => ({ what: element.getAttribute('aria-label') ?? element.textContent.trim(), wide: element.getBoundingClientRect().width, tall: element.getBoundingClientRect().height })),
  )

/** What is kept in the browser: the whole of it, to compare before and after. */
const kept = (page) => page.evaluate(() => localStorage.getItem('sruja'))

const focusedText = (page) => page.evaluate(() => document.activeElement?.textContent ?? '')
const focusedId = (page) => page.evaluate(() => document.activeElement?.id ?? '')

/**
 * Hands `file` to the picker that opens from `how`: a tap or a click on `chooser`, or Enter on it. With no `chooser`,
 * Enter goes to what already has the focus, which is the way a keyboard reaches the picker.
 */
async function chooseWith(page, chooser, file, how) {
  const picking = page.waitForEvent('filechooser')
  // Should the press itself go wrong, the wait for the picker is left with nothing to wait for, and must not say so over it.
  picking.catch(() => undefined)
  if (how === 'Enter') {
    if (chooser) await chooser.press('Enter')
    else await page.keyboard.press('Enter')
  } else await chooser[how]()
  await (await picking).setFiles(file)
}

/** What the first screen offers, by the names a person meets. */
function firstScreen(page) {
  const button = (name) => page.getByRole('button', { name, exact: true })
  const dialog = page.getByRole('dialog', { name: 'Import existing system' })
  return {
    button,
    opener: button('Import existing system'),
    dialog,
    said: dialog.getByRole('status'),
    close: dialog.getByRole('button', { name: 'Close', exact: true }),
    /** Waits for the sheet itself: while its code is still being fetched, a dialog of the same name says it is loading. */
    sheetReady: () => dialog.getByRole('tab', { name: 'Sruja file', exact: true }).waitFor(),
    chosenTab: dialog.getByRole('tab', { selected: true }),
    draw: dialog.getByRole('button', { name: 'Draw it', exact: true }),
  }
}

/** Opens the app on its first screen, holding nothing, and closes the page once `walk` has been through it. `viewport` says whether it is touched too. */
async function fromFirstScreen(browser, url, viewport, walk) {
  const { width, height, touch } = viewport
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce', hasTouch: Boolean(touch) })
  page.setDefaultTimeout(10000)
  // Playwright catches file pickers only while something listens. Without a listener that stays, it stops after one file
  // and starts again for the next, and a press in between opens a picker nobody hears of.
  page.on('filechooser', () => undefined)
  try {
    await page.goto(url)
    await page.getByRole('button', { name: 'Orders example', exact: true }).waitFor()
    // The first save creates the diagram with empty preferences. The debounced save fills in defaults.
    // Take the baseline after both writes so the full storage comparison still catches import side effects.
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('sruja'))?.prefs?.theme !== undefined)
    await walk(page, firstScreen(page))
  } finally {
    await page.close()
  }
}

export async function checkImportExistingSystem(browser, url) {
  // A shipped drawing, as the file a person would have saved.
  const diagram = await readFile(new URL('../examples/online-store.json', import.meta.url))
  const files = {
    diagram: { name: 'online-store.json', mimeType: 'application/json', buffer: diagram },
    notDiagram: { name: 'notes.json', mimeType: 'application/json', buffer: Buffer.from('{ not json') },
    compose: { name: 'docker-compose.yml', mimeType: 'text/yaml', buffer: Buffer.from(COMPOSE) },
    notDeployed: { name: 'readme.txt', mimeType: 'text/plain', buffer: Buffer.from('Nothing to read here.') },
  }
  await fromFirstScreen(browser, url, { width: 390, height: 844, touch: true }, async (page, { opener, dialog, sheetReady }) => {
    const before = await kept(page)
    await opener.tap()
    await sheetReady()
    await chooseWith(page, dialog.getByRole('button', { name: 'Preview a draft…' }), files.diagram, 'tap')
    const open = dialog.getByRole('button', { name: 'Open this draft' })
    await open.waitFor()
    const details = await dialog.innerText()
    assert.match(details, /Owner /)
    assert.match(details, /Retries .*Timeout /)
    assert.equal(await kept(page), before, 'preview changed local diagrams before confirmation')
    await open.tap()
    await dialog.waitFor({ state: 'hidden' })
    await resumeIfLanded(page)
    await page.locator('.react-flow__node').nth(6).waitFor()
    assert.notEqual(await kept(page), before, 'confirmed draft was not saved')
  })
  await withKeyboard(browser, url, files)
  await withTouch(browser, url, files)
  await leavingKeepsWork(browser, url, files)
  console.log(
    'Import existing system: on the first screen of a desktop and of a phone; a Sruja file, a Mermaid flowchart and a docker-compose file opened by keyboard at 1440 by 900 and by touch at 390 by 844, 320 by 568 and 844 by 390; a file and a flowchart that could not be read were said in the sheet and corrected there; Escape and Close left everything that was kept as it was.',
  )
}

async function withKeyboard(browser, url, files) {
  const desktop = { width: 1440, height: 900 }

  await fromFirstScreen(browser, url, desktop, async (page, { opener, dialog, said, chosenTab, sheetReady }) => {
    const key = (name) => page.keyboard.press(name)
    // On the first screen, beside the two ways to start, with nothing over it.
    assert(await uncovered(opener), 'Import existing system is offscreen or covered on a desktop')
    const before = await kept(page)
    await opener.focus()
    assert.equal(await focusedText(page), 'Import existing system', 'Import existing system cannot take the focus')
    await key('Enter')
    await dialog.waitFor()
    await sheetReady()
    // The focus lands on where the system will be kept, said before anything can be chosen.
    // It moves there just after the sheet is drawn, so it is waited for. Focus left anywhere else runs out of time.
    await page.waitForFunction(() => document.activeElement?.textContent.startsWith('It opens beside this blank system'))
    // As in every sheet here, Tab reaches Close first, then the chosen tab, then the way to choose a file.
    await key('Tab')
    assert.equal(await focusedText(page), '', 'Tab from the first line did not reach Close')
    await key('Tab')
    assert.equal(await focusedId(page), 'import-tab-file')
    assert.equal(await chosenTab.innerText(), 'Sruja file')
    await key('Tab')
    assert.equal(await focusedText(page), 'Choose a file…')

    // A file that is not a diagram is said in the sheet, with its reason, and the same key chooses another.
    await chooseWith(page, null, files.notDiagram, 'Enter')
    await said.filter({ hasText: 'is not a Sruja diagram' }).waitFor()
    assert.match(await said.innerText(), /This file is not valid JSON\./)
    assert.equal(await kept(page), before, 'a file that was refused changed what is kept')
    assert.equal(await page.locator('.react-flow__node').count(), 0)
    assert.equal(await focusedText(page), 'Choose another file…', 'the way to choose another file is not where the last choice was made')
    await chooseWith(page, null, files.diagram, 'Enter')
    await page.locator('.react-flow__node').nth(6).waitFor()
    await dialog.waitFor({ state: 'hidden' })
    assert.notEqual(await kept(page), before, 'the diagram file was not kept')
    // The button that started it went with the empty canvas, so the focus is on the drawing.
    assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('app__canvas') ?? false), true, 'the focus is nowhere after a file was opened')
  })

  await fromFirstScreen(browser, url, desktop, async (page, { opener, dialog, said, chosenTab, sheetReady }) => {
    const key = (name) => page.keyboard.press(name)
    await opener.focus()
    await key('Enter')
    await dialog.waitFor()
    await sheetReady()
    // The arrow keys move round the ways to import, and each says where the system will go.
    await key('Tab')
    await key('Tab')
    await key('ArrowRight')
    assert.equal(await focusedId(page), 'import-tab-mermaid')
    assert.equal(await chosenTab.innerText(), 'Mermaid')
    assert.match(await dialog.innerText(), /It takes the place of this blank system/)
    await key('Tab')
    assert.equal(await focusedId(page), 'import-name')
    await key('Tab')
    await page.keyboard.type('Just a sentence about a system.')
    await key('Tab')
    assert.equal(await focusedText(page), 'Draw it')
    await key('Enter')
    await said.filter({ hasText: 'The text holds no box yet' }).waitFor()
    assert.equal(await page.locator('.react-flow__node').count(), 0)

    // The words are replaced in the box, and the reason goes with them.
    await key('Shift+Tab')
    await key('ControlOrMeta+a')
    await page.keyboard.type(FLOWCHART)
    // The line itself stays on the page, empty, so a screen reader hears what is put into it later.
    assert.equal((await said.textContent()).trim(), '', 'the reason stayed after the words were corrected')
    await key('Tab')
    assert.equal(await focusedText(page), 'Show types')
    await key('Enter')
    const kind = dialog.getByLabel('Kind of API gateway')
    await kind.waitFor()
    await kind.selectOption('loadBalancer')
    await dialog.getByRole('button', { name: 'Draw it', exact: true }).press('Enter')
    await page.locator('.react-flow__node').nth(1).waitFor()
    await dialog.waitFor({ state: 'hidden' })
    // Each block says its name first, then what the review counts beside it.
    const names = (await page.locator('.react-flow__node').allTextContents()).map((text) => text.trim())
    assert(names.some((text) => text.startsWith('API gateway')) && names.some((text) => text.startsWith('Orders DB')), `the flowchart was not drawn: ${names.join(', ')}`)
  })

  await fromFirstScreen(browser, url, desktop, async (page, { opener, dialog, said, sheetReady }) => {
    const key = (name) => page.keyboard.press(name)
    await opener.focus()
    await key('Enter')
    await dialog.waitFor()
    await sheetReady()
    await key('Tab')
    await key('Tab')
    await key('End')
    assert.equal(await focusedId(page), 'import-tab-deployed')
    await key('Tab')
    await key('Tab')
    assert.equal(await focusedText(page), 'Choose deployed file…')

    // A deployed file that is not recognised is said, and another is chosen in its place.
    await chooseWith(page, null, files.notDeployed, 'Enter')
    const change = dialog.getByRole('button', { name: 'Chosen: readme.txt (change…)', exact: true })
    await change.waitFor()
    await key('Tab')
    assert.equal(await focusedText(page), 'Draw it')
    await key('Enter')
    await said.filter({ hasText: 'Could not recognise this file' }).waitFor()
    assert.equal(await page.locator('.react-flow__node').count(), 0)
    await chooseWith(page, change, files.compose, 'Enter')
    await dialog.getByRole('button', { name: 'Chosen: docker-compose.yml (change…)', exact: true }).waitFor()
    assert.equal(await page.getByLabel('Name', { exact: true }).inputValue(), 'docker-compose', 'a deployed file was not named after its file')
    await dialog.getByRole('button', { name: 'Draw it', exact: true }).press('Enter')
    await page.locator('.react-flow__node').nth(2).waitFor()
    await dialog.waitFor({ state: 'hidden' })
    const systems = await page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('sruja')).systems).map((system) => system.name))
    assert.deepEqual(systems, ['docker-compose'], 'a deployed file did not take the place of the blank system, as the sheet said it would')
  })
}

async function withTouch(browser, url, files) {
  for (const [width, height] of [[390, 844], [320, 568], [844, 390]]) {
    const viewport = { width, height, touch: true }
    const at = `${width}×${height}`
    // A window too short for the whole sheet scrolls it, so there a control is asked to be reachable, not in view.
    const inView = height < 500 ? reachable : uncovered

    await fromFirstScreen(browser, url, viewport, async (page, { opener, dialog, said, sheetReady }) => {
      assert(await uncovered(opener), `${at}: Import existing system is offscreen or covered on a phone`)
      // Firefox can lose a fraction of a pixel when Playwright subtracts rounded corner coordinates.
      // Read the rendered height directly, as for the controls in the sheet.
      const openerHeight = await opener.evaluate(element => element.getBoundingClientRect().height)
      assert(openerHeight >= TARGET, `${at}: Import existing system is ${openerHeight}px tall, too short for a finger`)
      const before = await kept(page)
      await opener.tap()
      await dialog.waitFor()
      await sheetReady()
      // Every target is one a finger can be counted on to hit, and the three ways stand in one row.
      const controls = await targets(dialog)
      assert(controls.length >= 5, `${at}: only ${controls.length} controls were found in the sheet, so their size says nothing`)
      for (const { what, wide, tall } of controls) {
        assert(wide >= TARGET && tall >= TARGET, `${at}: "${what}" is ${wide.toFixed(0)}×${tall.toFixed(0)}, too small for a finger`)
      }
      const rows = new Set(await dialog.getByRole('tab').evaluateAll((tabs) => tabs.map((tab) => Math.round(tab.getBoundingClientRect().top))))
      assert(rows.size === 1, `${at}: the ways to import do not stand in one row`)

      // A refused file is said where it can be read, with the way to choose another beside it.
      await chooseWith(page, dialog.getByRole('button', { name: 'Choose a file…', exact: true }), files.notDiagram, 'tap')
      await said.filter({ hasText: 'is not a Sruja diagram' }).waitFor()
      assert.equal(await kept(page), before, `${at}: a file that was refused changed what is kept`)
      assert(await inView(said), `${at}: the reason a file was refused cannot be reached`)
      const again = dialog.getByRole('button', { name: 'Choose another file…', exact: true })
      assert(await inView(again), `${at}: the way to choose another file cannot be reached`)
      await chooseWith(page, again, files.diagram, 'tap')
      await resumeIfLanded(page)
      await page.locator('.react-flow__node').nth(6).waitFor()
      await dialog.waitFor({ state: 'hidden' })
      assert.notEqual(await kept(page), before, `${at}: the diagram file was not kept`)
    })
  }

  // The width of the issue, for the other two ways and for leaving.
  const phone = { width: 390, height: 844, touch: true }

  await fromFirstScreen(browser, url, phone, async (page, { opener, dialog, draw }) => {
    await opener.tap()
    await dialog.getByRole('tab', { name: 'Mermaid', exact: true }).tap()
    await dialog.getByRole('textbox', { name: "Your flowchart, in Mermaid's words", exact: true }).fill(FLOWCHART)
    await dialog.getByRole('button', { name: 'Show types', exact: true }).tap()
    await dialog.getByLabel('Kind of API gateway').waitFor()
    await draw.tap()
    await resumeIfLanded(page)
    await page.locator('.react-flow__node').nth(1).waitFor()
    await dialog.waitFor({ state: 'hidden' })
  })

  await fromFirstScreen(browser, url, phone, async (page, { opener, dialog, draw }) => {
    await opener.tap()
    await dialog.getByRole('tab', { name: 'Deployed file', exact: true }).tap()
    await chooseWith(page, dialog.getByRole('button', { name: 'Choose deployed file…', exact: true }), files.compose, 'tap')
    await dialog.getByRole('button', { name: 'Chosen: docker-compose.yml (change…)', exact: true }).waitFor()
    await draw.tap()
    await resumeIfLanded(page)
    await page.locator('.react-flow__node').nth(2).waitFor()
    await dialog.waitFor({ state: 'hidden' })
  })

  await fromFirstScreen(browser, url, phone, async (page, { opener, dialog, close, sheetReady }) => {
    const before = await kept(page)
    await opener.tap()
    await dialog.waitFor()
    await sheetReady()
    // A press beside the sheet never closes it: only the sheet knows what closing would lose.
    await page.touchscreen.tap(4, 4)
    assert(await dialog.isVisible(), 'a press beside the sheet closed it')
    assert(await uncovered(close), 'Close is offscreen or covered on a phone')
    await close.tap()
    await dialog.waitFor({ state: 'hidden' })
    assert.equal(await kept(page), before, 'closing the sheet changed what is kept')
  })
}

/** With a diagram of the person's own kept beside a blank system, opening the sheet on the blank one, refusing a file and leaving changes nothing. */
async function leavingKeepsWork(browser, url, files) {
  await fromFirstScreen(browser, url, { width: 1280, height: 800 }, async (page, { opener, dialog, sheetReady }) => {
    await page.locator('#empty-add-block').click()
    await page.locator('#quick-add-types').click()
    const search = page.getByRole('combobox', { name: 'Search for a block to add' })
    await search.fill('Service')
    await search.press('Enter')
    await page.locator('#quick-add-name').fill('Orders')
    await page.locator('#quick-add-name').press('Enter')
    await page.locator('.react-flow__node').waitFor()
    // A new, blank system beside it: the one whose empty canvas offers the import.
    await page.getByRole('button', { name: /^Sruja — Library/ }).click()
    await page.locator('.library__new').getByRole('button', { name: 'New', exact: true }).click()
    await opener.waitFor()
    // newSystem gives the diagram and its system the same timestamp. Wait for the
    // blank diagram's first autosave before comparing every byte across dismissal.
    await page.waitForFunction(() => {
      const { diagrams, open, systems } = JSON.parse(localStorage.getItem('sruja'))
      const current = diagrams.find((diagram) => diagram.id === open)
      return current.model.nodes.length === 0 && current.savedAt > Date.parse(systems[current.systemId].createdAt)
    })
    const blocksOf = () =>
      page.evaluate(() => {
        const { diagrams, systems } = JSON.parse(localStorage.getItem('sruja'))
        return { blocks: diagrams.map((diagram) => diagram.model.nodes.length).sort(), systems: Object.values(systems).map((system) => system.name).sort() }
      })
    const work = await blocksOf()
    assert.equal(work.blocks.reduce((sum, blocks) => sum + blocks, 0), 1, 'the walk did not draw a block first')
    const before = await kept(page)

    // Escape, with a refused file behind it.
    await opener.click()
    await dialog.waitFor()
    await sheetReady()
    await chooseWith(page, dialog.getByRole('button', { name: 'Choose a file…', exact: true }), files.notDiagram, 'click')
    await dialog.getByRole('status').filter({ hasText: 'is not a Sruja diagram' }).waitFor()
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    assert.equal(await kept(page), before, 'Escape after a refused file changed what is kept')
    assert.deepEqual(await blocksOf(), work, 'Escape changed the diagrams kept')
    // The sheet gives the focus back to the button that opened it.
    assert.equal(await focusedId(page), 'empty-import', 'Escape left the focus nowhere')

    // The Close button, with nothing chosen.
    await opener.click()
    await dialog.waitFor()
    await sheetReady()
    await dialog.getByRole('button', { name: 'Close', exact: true }).click()
    await dialog.waitFor({ state: 'hidden' })
    assert.equal(await kept(page), before, 'the Close button changed what is kept')
    assert.equal(await page.locator('.react-flow__node').count(), 0, 'the blank system the sheet was opened on is no longer blank')

    // After a reload the work is as it was: nothing of the visit to the sheet was written.
    await page.reload()
    await opener.waitFor()
    assert.deepEqual(await blocksOf(), work, 'the work kept did not survive the visit to the sheet')
  })
}
