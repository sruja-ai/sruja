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
    await rename.press('Escape')

    await actions.click()
    await page.getByRole('menuitem', { name: 'Duplicate system' }).click()
    await library.click()
    await rows.first().getByText('Orders system example (2) overview', { exact: true }).waitFor()
    const copied = await rows.locator('.library__name').allTextContents()
    assert.equal(copied.length, original.length + 2)
    for (const name of original) assert(copied.includes(name))
  } finally {
    await page.close()
  }
}
