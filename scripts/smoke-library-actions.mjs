import assert from 'node:assert/strict'

/** The first row's menu overlaps other open buttons. Real clicks must stay on that row. */
export async function checkLibraryActions(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1024, height: 664 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(5000)
  const library = page.getByRole('button', { name: /^Library/ })
  const rows = page.locator('.library__row')
  const actions = rows.first().getByRole('button', { name: 'Actions for Orders system example', exact: true })
  try {
    await page.goto(url + '?example=orders')
    await page.locator('.react-flow__node').first().waitFor()
    await library.click()
    const original = await rows.locator('.library__name').allTextContents()
    // The example took the place of the blank system a first visit starts with.
    assert.deepEqual(original.toSorted(), ['Orders API, inside', 'Orders system example'])

    await actions.click()
    await page.getByRole('menuitem', { name: 'Rename' }).click()
    const rename = page.getByRole('textbox', { name: 'New name for Orders system example' })
    await rename.waitFor()
    await rename.fill('Discard this name')
    await rename.press('Escape')

    const menu = page.getByRole('menu', { name: 'Actions for Orders system example' })
    await actions.click()
    await menu.waitFor()
    await actions.press('Escape')
    await menu.waitFor({ state: 'hidden' })
    assert(await actions.isVisible(), 'Escape closed the Library with the menu')
    await page.keyboard.press('Escape')
    await actions.waitFor({ state: 'hidden' })
    await library.click()

    const choose = async (name, action) => {
      await page.getByRole('button', { name: `Actions for ${name}`, exact: true }).click()
      await page.getByRole('menuitem', { name: action, exact: true }).click()
    }
    const current = rows.locator('[aria-current="true"] .library__name')
    const child = 'Orders API, inside'
    const copy = child + ' (2)'
    await choose(child, 'Duplicate')
    await library.click()
    assert.equal(await current.innerText(), copy)
    assert.equal(await rows.count(), original.length + 1)

    await choose(copy, 'Rename')
    const input = page.getByRole('textbox', { name: `New name for ${copy}` })
    await input.fill('Scratch diagram')
    // Native Tab would also blur the field. Verify the dialog took control of the key.
    const handled = await input.evaluate((field) =>
      !field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })),
    )
    assert(handled, 'Tab escaped the dialog focus trap')
    await library.click()
    assert.equal(await current.innerText(), 'Scratch diagram')

    await choose(child, 'Open')
    await library.click()
    assert.equal(await current.innerText(), child)
    await choose('Scratch diagram', 'Delete')
    await page.getByRole('button', { name: 'Delete', exact: true }).click()
    await library.click()
    assert.deepEqual((await rows.locator('.library__name').allTextContents()).toSorted(), original.toSorted())

    await choose('Orders system example', 'Open')
    await library.click()

    await actions.click()
    await page.getByRole('menuitem', { name: 'Duplicate system' }).click()
    await library.click()
    await rows.first().getByText('Orders system example (2) overview', { exact: true }).waitFor()
    const copied = await rows.locator('.library__name').allTextContents()
    assert.equal(copied.length, original.length + 2)
    for (const name of original) assert(copied.includes(name))

    await choose('Orders system example (2) overview', 'Rename')
    const overview = page.getByRole('textbox', { name: 'New name for Orders system example (2) overview' })
    await overview.fill('Draft')
    await overview.press('Enter')
    await page.getByRole('button', { name: 'Library — Draft', exact: true }).waitFor()
  } finally {
    await page.close()
  }
}
