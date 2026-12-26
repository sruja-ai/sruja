import assert from 'node:assert/strict'

/*
 * The name of a property gives the focus to its field and changes nothing (#650). A label belongs to the first control in it,
 * so a Reset button inside the label was pressed by a click on the name, and what had been set was gone.
 */

const VALUES = { tier: 'gold', seats: 4, audited: true, period: 'weeks', region: 'south' }
const choices = (...names) => names.map((name) => ({ value: name.toLowerCase(), label: name }))
/** A block type with one property of every kind it can have, each under a name no other field has. */
const PROPS = [
  { key: 'tier', label: 'Tier name', type: 'text' },
  { key: 'seats', label: 'Seats sold', type: 'number', nullable: true },
  { key: 'audited', label: 'Audited yearly', type: 'boolean' },
  { key: 'period', label: 'Settles in', type: 'enum', options: choices('Days', 'Weeks') },
  { key: 'region', label: 'Sold in', type: 'enum', options: choices('North', 'South', 'East') },
]
/** How assistive technology finds the field of each property: its role, and the name it must have. */
const ROLES = { tier: 'textbox', seats: 'textbox', audited: 'switch', period: 'group', region: 'combobox' }

const seed = (props) => ({
  version: 3,
  open: 'names',
  prefs: {},
  diagrams: [{
    id: 'names', name: 'Names', savedAt: Date.now(), systemId: 'names', parent: null, viewport: { x: 40, y: 60, zoom: 1 },
    model: {
      version: 1, level: 'containers', packs: [{ id: 'core', version: '1.0.0' }], edges: [], dismissed: [], layout: { books: { x: 40, y: 40, w: 210, h: 80 } },
      blocks: [{ type: 'ledger', label: 'Ledger', icon: 'service', colour: '#4F6BED', category: 'Compute', extends: 'service', props: PROPS }],
      nodes: [{ id: 'books', type: 'ledger', name: 'Books', props }],
    },
  }],
  systems: { names: { id: 'names', name: 'Names', rootDiagramId: 'names', createdAt: '2026-12-24T00:00:00.000Z', updatedAt: '2026-12-24T00:00:00.000Z' } },
  lastOpenedSystemId: 'names',
})

/** The stored values of the block, once a save that was due has had its time. */
async function storedProps(page) {
  await page.waitForTimeout(700)
  return page.evaluate(() => JSON.parse(localStorage.getItem('sruja')).diagrams.find((one) => one.id === 'names').model.nodes[0].props)
}

/** Presses the name of every property, then its Reset button with the keyboard, with a mouse and by touch. */
export async function checkFieldNames(browser, url) {
  for (const phone of [false, true]) {
    const at = phone ? '390px by touch' : '1440px with a mouse'
    const context = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, hasTouch: phone, reducedMotion: 'reduce' })
    await context.addInitScript((saved) => localStorage.setItem('sruja', saved), JSON.stringify(seed(VALUES)))
    const page = await context.newPage()
    page.setDefaultTimeout(8000)
    const press = (control) => (phone ? control.tap() : control.click())
    try {
      // Hold any separately loaded type picker until the pointer is down. Its arrival
      // used to move the property labels between pointer-down and pointer-up.
      const picker = Promise.withResolvers()
      if (!phone) await page.route('**/ChangeBlockType-*.js', async route => {
        await picker.promise
        await route.continue()
      })
      await page.goto(url)
      await press(page.locator('.react-flow__node[data-id="books"]'))
      const properties = page.getByRole('tab', { name: 'Properties', exact: true })
      await properties.waitFor()
      await press(properties)
      for (const { key, label } of PROPS) {
        const field = page.getByRole(ROLES[key], { name: label, exact: true })
        await field.waitFor()
        const name = page.locator('.field__heading .field__label', { hasText: label })
        if (key === 'region' && !phone) {
          await name.scrollIntoViewIfNeeded()
          const box = await name.boundingBox()
          await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
          await page.mouse.down()
          picker.resolve()
          await page.getByRole('button', { name: 'Change type', exact: true }).waitFor()
          await page.mouse.up()
        } else await press(name)
        assert(await field.evaluate((one) => one.contains(document.activeElement)), `${at}: a press on "${label}" did not give its field the focus`)
        assert.equal(await page.getByRole('button', { name: `Reset ${label}`, exact: true }).count(), 1, `${at}: a press on "${label}" reset it`)
      }
      assert.deepEqual(await storedProps(page), VALUES, `${at}: a press on a name changed a value`)

      for (const { key, label } of PROPS) {
        const reset = page.getByRole('button', { name: `Reset ${label}`, exact: true })
        await reset.focus()
        await page.keyboard.press('Enter')
        await reset.waitFor({ state: 'detached' })
        // The field has the same name with nothing in it.
        const field = page.getByRole(ROLES[key], { name: label, exact: true })
        assert(await field.evaluate((one) => one.contains(document.activeElement)), `${at}: Reset did not give the focus to "${label}"`)
      }
      assert.deepEqual(await storedProps(page), {}, `${at}: Reset left a value`)
      console.log(`Names of properties at ${at}: a press on each of ${PROPS.length} kinds focuses its field and keeps its value; Reset clears it and focuses the field.`)
    } finally {
      await context.close()
    }
  }
}
