import assert from 'node:assert/strict'

/*
 * Custom blocks (#571): a type defined in the sheet is drawn, given values, and then changed. Changing it keeps its
 * id, so the block drawn with it keeps its type and its values and shows the new name. One undo takes the change back,
 * and a reload keeps it. What the file would refuse is refused at its field.
 *
 * By keyboard on a desktop and by touch on a phone, each on the empty canvas of a first visit.
 */

const TYPE = 'Payment ledger'
const RENAMED = 'Settlement ledger'
/** Two of the core colours, as the sheet names them and as the canvas paints them. */
const COLOURS = [['Rose', '#D2557B'], ['Teal', '#0E9F8A']]
/** Presses a control the way the device has: Enter on a desktop, a tap on a phone. */
const act = (phone, control) => (phone ? control.tap() : control.press('Enter'))

/** The values the walk gives the drawn block: one for each of its four properties. What a service starts with stays a default, not a value. */
const VALUES = { fee: 12, settlesIn: 'weeks', audited: true, note: 'Paid monthly' }

/** What is saved of the open diagram. */
const openModel = (page) =>
  page.evaluate(() => {
    const kept = JSON.parse(localStorage.getItem('sruja'))
    return kept.diagrams.find((diagram) => diagram.id === kept.open).model
  })

/** Waits for the save, which follows a change by a moment, to hold `text` (or to have lost it, with `lost`). */
const saved = (page, text, lost = false) =>
  page.waitForFunction(([wanted, gone]) => (localStorage.getItem('sruja') ?? '').includes(wanted) !== gone, [text, lost])

/** What the block on the canvas says of itself, and the colour its type paints it in. */
const drawn = (page, id) =>
  page.locator(`.react-flow__node[data-id="${id}"]`).evaluate((node) => ({
    said: node.getAttribute('aria-label') ?? '',
    colour: node.querySelector('[style*="--block"]')?.style.getPropertyValue('--block') ?? '',
  }))

/** Chooses one tile of a group: with the arrow keys from the first tile on a desktop, with a tap on the tile on a phone. */
async function choose(page, phone, sheet, group, name) {
  const tile = sheet.locator(`.custom-block-${group} label.custom-block-choice`, { hasText: name })
  if (phone) return tile.tap()
  const radios = sheet.locator(`.custom-block-${group} input[type="radio"]`)
  const at = await sheet.locator(`.custom-block-${group} label.custom-block-choice`).evaluateAll((tiles, text) => tiles.findIndex((one) => one.textContent.trim() === text), name)
  await radios.first().focus()
  for (let step = 0; step < at; step++) await page.keyboard.press('ArrowRight')
  assert.equal(await radios.nth(at).isChecked(), true, `${name} was not chosen with the arrow keys`)
}

/** What stands past its own edge inside the sheet, or past the window: nothing may. */
async function nothingSideways(page, sheet, width, what, at) {
  const pressed = await sheet.evaluate((card) =>
    [card, ...card.querySelectorAll('*')]
      .filter((one) => !one.classList.contains('visually-hidden') && one.scrollWidth > one.clientWidth + 1 && getComputedStyle(one).overflowX !== 'visible')
      .map((one) => one.className || one.tagName),
  )
  assert.deepEqual(pressed, [], `${at}: something in the sheet (${what}) scrolls sideways: ${JSON.stringify(pressed)}`)
  const box = await sheet.boundingBox()
  assert(box !== null && box.x >= -0.5 && box.x + box.width <= width + 0.5, `${at}: the sheet (${what}) stands past a side of the window: ${JSON.stringify(box)}`)
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${at}: the page scrolls sideways (${what})`)
}

/** On a phone, every control of the sheet and every tile is a finger's size on each side. A checkbox is tapped through its label. */
async function nothingTooSmall(page, sheet, what, at) {
  const small = await sheet.evaluate((card) =>
    [...card.querySelectorAll('button, input:not([type="radio"]):not([type="checkbox"]), select, label.custom-block-choice, label.choice')]
      .filter((one) => !one.disabled && one.getBoundingClientRect().width > 0)
      .map((one) => ({ what: one.getAttribute('aria-label') ?? one.textContent.trim(), wide: one.getBoundingClientRect().width, tall: one.getBoundingClientRect().height }))
      .filter((one) => one.wide < 43.5 || one.tall < 43.5),
  )
  assert.deepEqual(small, [], `${at}: a control of the sheet (${what}) is too small for a finger: ${JSON.stringify(small)}`)
}

/** A field that was refused: tied by its description to a message read out at once, and holding the focus. A field that can be, is marked wrong. */
async function refused(page, sheet, field, said, at, marked = true) {
  if (marked) assert.equal(await field.getAttribute('aria-invalid'), 'true', `${at}: the field is not marked wrong`)
  const described = await field.getAttribute('aria-describedby')
  assert(described, `${at}: the field names no message`)
  const message = page.locator(`[id="${described}"]`)
  assert.equal(await message.count(), 1, `${at}: the message the field names is not on the page`)
  assert.equal(await message.getAttribute('role'), 'alert', `${at}: the message is not read out`)
  assert.match(await message.innerText(), said, `${at}: the message`)
  assert(await field.evaluate((one) => one === document.activeElement), `${at}: the focus did not go to the field that was refused`)
}

/** Adds a property to the type being written, with the options of a choice. */
async function addProperty(page, phone, sheet, at, label, kind, options = []) {
  await act(phone, sheet.getByRole('button', { name: 'Add a property', exact: true }))
  await sheet.locator(`#custom-block-prop-p${at}-label`).fill(label)
  await sheet.locator(`#custom-block-prop-p${at}-kind`).selectOption(kind)
  // A property's fields are named by their group ("Property 1"), so they are told apart here by their ids.
  for (const [index, text] of options.entries()) await sheet.locator(`#custom-block-prop-p${at}-option-o${index + 1}`).fill(text)
}

/** Selects the block and opens the Properties tab of the inspector, where its properties are edited. */
async function openPropertiesOf(page, phone, id) {
  const node = page.locator(`.react-flow__node[data-id="${id}"]`)
  const properties = page.getByRole('tab', { name: 'Properties', exact: true })
  // A block that is chosen already is left as it is: on a phone the review stands over the canvas.
  if (!(await node.evaluate((one) => one.classList.contains('selected')))) {
    if (!phone) await node.focus()
    await act(phone, node)
    await properties.waitFor()
  }
  if (!(await properties.isVisible())) await act(phone, page.getByRole('button', { name: /review panel/i }).first())
  await act(phone, properties)
}

/** Gives the drawn block a value for each of the four properties, from the Properties tab of the inspector. */
async function giveValues(page, phone, id, at) {
  await openPropertiesOf(page, phone, id)
  const fee = page.getByRole('textbox', { name: 'Fee', exact: true })
  await fee.fill('12')
  await fee.press('Enter')
  await act(phone, page.getByRole('radio', { name: 'Weeks', exact: true }))
  await act(phone, page.getByRole('switch', { name: 'Audited', exact: true }))
  const note = page.getByRole('textbox', { name: 'Note', exact: true })
  await note.fill('Paid monthly')
  await note.press('Enter')
  // The save follows a moment after the last value.
  await page.waitForFunction((wanted) => localStorage.getItem('sruja').includes(wanted), 'Paid monthly')
  assert.deepEqual((await openModel(page)).nodes.find((one) => one.id === id)?.props, VALUES, `${at}: the values given to the block`)
}

/** What the inspector shows of the property under `label`: the value that stayed with it through the key. */
async function valuesKept(page, phone, label, id) {
  await openPropertiesOf(page, phone, id)
  assert.equal(await page.getByRole('textbox', { name: label, exact: true }).inputValue(), '12', 'the relabelled property lost its value')
  assert.equal(await page.getByRole('radio', { name: 'Weeks', exact: true }).isChecked(), true, 'the choice lost its value')
  // A text field with a value shows a Reset button, and is told from the others by it.
  const note = page.locator('.field', { has: page.getByRole('button', { name: 'Reset Note', exact: true }) }).locator('input')
  assert.equal(await note.inputValue(), 'Paid monthly', 'the text lost its value')
}

/** Puts the sheet away the way the device does: Escape on a desktop, its Close button on a phone. */
async function putAway(page, phone, sheet) {
  if (phone) await sheet.getByRole('button', { name: 'Close', exact: true }).tap()
  else await page.keyboard.press('Escape')
  await sheet.waitFor({ state: 'detached' })
}

async function walk(browser, url, { width, height }) {
  const phone = width === 390
  const at = `${width}px`
  const [colour, painted] = phone ? COLOURS[0] : COLOURS[1]
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: phone, reducedMotion: 'reduce' })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  const wrong = []
  page.on('pageerror', (error) => wrong.push(error.message))
  try {
    await page.goto(url)
    // The empty canvas's own way to add a block: the canvas holds another control of the same name beside it now.
    await page.locator('#empty-add-block').waitFor()
    // A phone starts by only looking at the drawing. Drawing needs its edit mode, which Undo on the bar says is on.
    if (phone && (await page.getByRole('button', { name: 'Undo', exact: true }).count()) === 0) {
      await page.getByRole('button', { name: 'More', exact: true }).tap()
      await page.getByRole('button', { name: 'Edit diagram', exact: true }).tap()
    }

    const sheet = page.getByRole('dialog', { name: 'Custom blocks' })
    const openSheet = async () => {
      await act(phone, page.getByRole('button', { name: 'More', exact: true }))
      await act(phone, page.getByRole('button', { name: 'Advanced tools' }))
      await act(phone, page.getByRole('button', { name: /^Custom blocks/ }))
      // A card with the same name stands in while the sheet is fetched, and is taken away when it arrives.
      await sheet.getByRole('button', { name: 'Add a block type', exact: true }).waitFor()
    }
    const save = () => act(phone, sheet.getByRole('button', { name: 'Save changes', exact: true }))
    const nameField = sheet.getByLabel('Name', { exact: true })

    // Define a type with a number, a yes-or-no, a choice and a text property.
    await openSheet()
    await nothingSideways(page, sheet, width, 'the list', at)
    await act(phone, sheet.getByRole('button', { name: 'Add a block type', exact: true }))
    await nameField.fill(TYPE)
    await sheet.getByLabel('Is a kind of', { exact: true }).selectOption('service')
    await choose(page, phone, sheet, 'colours', colour)
    await choose(page, phone, sheet, 'icons', 'Database')
    // A ledger can look like a data store while still following the service rules.
    await choose(page, phone, sheet, 'shapes', 'Cylinder')
    await addProperty(page, phone, sheet, 1, 'Settles in', 'enum', ['Days', 'Weeks'])
    await addProperty(page, phone, sheet, 2, 'Audited', 'boolean')
    await addProperty(page, phone, sheet, 3, 'Fee', 'number')
    await addProperty(page, phone, sheet, 4, 'Note', 'text')
    await nothingSideways(page, sheet, width, 'the editor', at)
    if (phone) await nothingTooSmall(page, sheet, 'the editor', at)

    await save()
    await sheet.getByRole('button', { name: `Change ${TYPE}`, exact: true }).waitFor()
    assert.equal(await sheet.getByText('a kind of service', { exact: true }).count(), 1, `${at}: the list does not say what the type is a kind of`)
    const focusAfterSave = await page.evaluate(() => document.activeElement?.id)
    assert.equal(focusAfterSave, 'custom-block-change-paymentLedger', `${at}: the focus after saving`)
    await saved(page, '"type":"paymentLedger"')
    const defined = (await openModel(page)).blocks
    assert.deepEqual(defined, [{
      type: 'paymentLedger', label: TYPE, icon: 'database', colour: painted, category: 'Compute', extends: 'service',
      props: [
        { key: 'settlesIn', label: 'Settles in', type: 'enum', options: [{ value: 'days', label: 'Days' }, { value: 'weeks', label: 'Weeks' }] },
        { key: 'audited', label: 'Audited', type: 'boolean' },
        { key: 'fee', label: 'Fee', type: 'number', nullable: true },
        { key: 'note', label: 'Note', type: 'text' },
      ],
    }])
    await putAway(page, phone, sheet)

    // Draw a block of the type and give it a value for each property.
    await act(phone, page.locator('#empty-add-block'))
    await page.locator('#quick-add-types').click()
    const search = page.getByRole('combobox', { name: 'Search for a block to add' })
    await search.fill(TYPE)
    if (phone) await page.getByRole('option').first().tap()
    else await search.press('Enter')
    await page.locator('#quick-add-name').fill(`${TYPE} 1`)
    await page.locator('#quick-add-name').press('Enter')
    const block = page.locator('.react-flow__node.selected')
    await block.waitFor()
    const id = (await block.getAttribute('data-id')) ?? ''
    assert.match((await drawn(page, id)).said, new RegExp(`^${TYPE} 1, ${TYPE}, block, `), `${at}: the block as first drawn`)
    assert.equal((await drawn(page, id)).colour, painted, `${at}: the colour the block is painted in`)
    await giveValues(page, phone, id, at)

    // Change the type: its name, its colour and the label of a property.
    await openSheet()
    await act(phone, sheet.getByRole('button', { name: `Change ${TYPE}`, exact: true }))
    await nameField.fill(RENAMED)
    await choose(page, phone, sheet, 'colours', phone ? COLOURS[1][0] : COLOURS[0][0])
    await sheet.locator('#custom-block-prop-p3-label').fill('Handling fee')
    await save()
    await sheet.getByRole('button', { name: `Change ${RENAMED}`, exact: true }).waitFor()
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'custom-block-change-paymentLedger', `${at}: the focus after changing`)
    await putAway(page, phone, sheet)

    // The block drawn with it is the same block: its type, its values and its own name stayed; it shows the new name and colour.
    const after = await drawn(page, id)
    assert.equal(after.said.split(', ').slice(0, 2).join(', '), `${TYPE} 1, ${RENAMED}`, `${at}: the drawn block after its type was changed`)
    assert.equal(after.colour, phone ? COLOURS[1][1] : COLOURS[0][1], `${at}: the block's colour after its type was changed`)
    await saved(page, 'Handling fee')
    const changed = (await openModel(page)).blocks
    assert.deepEqual(changed, [{ ...defined[0], label: RENAMED, colour: phone ? COLOURS[1][1] : COLOURS[0][1], props: defined[0].props.map((field) => (field.key === 'fee' ? { ...field, label: 'Handling fee' } : field)) }], `${at}: the types after the change`)
    assert.equal((await openModel(page)).nodes.find((one) => one.id === id)?.type, 'paymentLedger', `${at}: the drawn block changed its type`)
    await valuesKept(page, phone, 'Handling fee', id)

    // One undo takes the change back, and one redo brings it again. On a phone the panel covers Undo.
    if (!phone) {
      await page.getByRole('button', { name: 'Undo', exact: true }).press('Enter')
      // The block keeps its own name; what it says of its kind goes back to the old name of the type.
      await page.waitForFunction(([wanted, id]) => document.querySelector(`.react-flow__node[data-id="${id}"]`)?.getAttribute('aria-label')?.startsWith(`${wanted} 1, ${wanted},`), [TYPE, id])
      await saved(page, 'Handling fee', true)
      assert.deepEqual((await openModel(page)).blocks, defined, `${at}: one undo did not take the change back`)
      assert.equal((await drawn(page, id)).colour, painted, `${at}: the colour after the undo`)
      await valuesKept(page, phone, 'Fee', id)
      await page.getByRole('button', { name: 'Redo', exact: true }).press('Enter')
      await page.waitForFunction(([wanted, other, id]) => document.querySelector(`.react-flow__node[data-id="${id}"]`)?.getAttribute('aria-label')?.startsWith(`${wanted} 1, ${other},`), [TYPE, RENAMED, id])
    }

    // A reload keeps it all.
    await saved(page, 'Handling fee')
    await page.reload()
    await page.locator(`.react-flow__node[data-id="${id}"]`).waitFor()
    assert.match((await drawn(page, id)).said, new RegExp(`^${TYPE} 1, ${RENAMED}, block, `), `${at}: the drawn block after a reload`)
    assert.equal((await openModel(page)).blockShapes.paymentLedger, 'cylinder', `${at}: the outline after a reload`)
    assert.equal(await page.locator(`.react-flow__node[data-id="${id}"] .block--cylinder`).count(), 1, `${at}: the cylinder was not drawn`)
    assert.deepEqual((await openModel(page)).blocks, changed, `${at}: the types after a reload`)
    assert.deepEqual((await openModel(page)).nodes.find((one) => one.id === id)?.props, VALUES, `${at}: the values after a reload`)

    // A name another type already has, and a choice without options, are refused at their fields.
    await openSheet()
    await act(phone, sheet.getByRole('button', { name: 'Add a block type', exact: true }))
    await nameField.fill(RENAMED.toUpperCase())
    await addProperty(page, phone, sheet, 1, 'Speed', 'enum')
    await save()
    await refused(page, sheet, nameField, new RegExp(`"${RENAMED}" is already the name of another block type`), at)
    assert.equal(((await openModel(page)).blocks ?? []).length, 1, `${at}: a refused type was saved`)

    await nameField.fill('Till')
    await save()
    await refused(page, sheet, sheet.locator('#custom-block-prop-p1-option-o1'), /Give the option a label/, at)
    await sheet.locator('#custom-block-prop-p1-option-o1').fill('Fast')
    await act(phone, sheet.getByRole('button', { name: 'Remove option 2', exact: true }))
    await save()
    const addOption = sheet.getByRole('button', { name: 'Add an option', exact: true })
    await refused(page, sheet, addOption, /A choice needs at least two options/, at, false)
    assert.equal(((await openModel(page)).blocks ?? []).length, 1, `${at}: a choice without options was saved`)

    // Leaving it is asked about, and discarding saves nothing.
    await act(phone, sheet.getByRole('button', { name: 'Cancel', exact: true }))
    await sheet.getByText('This block type has changes that are not saved.').waitFor()
    assert(await sheet.getByRole('button', { name: 'Keep editing', exact: true }).evaluate((one) => one === document.activeElement), `${at}: the focus after asking`)
    await act(phone, sheet.getByRole('button', { name: 'Discard changes', exact: true }))
    await sheet.getByRole('button', { name: `Change ${RENAMED}`, exact: true }).waitFor()
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'custom-block-add', `${at}: the focus after discarding`)
    assert.deepEqual((await openModel(page)).blocks, changed, `${at}: discarding saved something`)
    await putAway(page, phone, sheet)

    assert(wrong.length === 0, `${at}: the page went wrong: ${wrong.join(' | ')}`)
    console.log(`${at}${phone ? ' with touch' : ' by keyboard'}: a type with a number, a yes-or-no, a choice and a text property was defined and drawn, given values, and changed in name, colour and one property label. The block kept its type and values${phone ? '' : ', one undo took the change back and one redo brought it'}, and a reload kept it. A duplicate name and a choice without options were refused at their fields.`)
  } finally {
    await context.close()
  }
}

/** Runs the walk by keyboard on a desktop and by touch on a phone. */
export async function checkCustomBlocks(browser, url) {
  for (const [width, height] of [[1440, 900], [390, 844]]) await walk(browser, url, { width, height })
}
