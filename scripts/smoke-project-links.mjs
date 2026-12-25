import assert from 'node:assert/strict'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const folder = fileURLToPath(new URL('../examples/project-links', import.meta.url))

/** Walk a real folder without importing it into the current editor. */
export async function checkProjectLinks(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1024, height: 700 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(7000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const button = name => page.getByRole('button', { name, exact: true })
  const library = page.getByRole('button', { name: /^Sruja — Library/ })
  const rows = page.locator('.library__name')
  try {
    await page.goto(url + '?example=orders')
    await page.locator('.react-flow__node').first().waitFor()
    await library.click()
    const original = await rows.allTextContents()
    await button('Browse a project…').click()
    const dialog = page.getByRole('dialog', { name: 'Local project · Read only' })
    // The overview remains usable with a missing target. Reselect the full folder to repair it.
    await dialog.locator('input[name="project-files"]').setInputFiles(join(folder, 'system.json'))
    await button('Open Payments').click()
    await button('Retry').click()
    await button('Retry').waitFor()
    assert.match(await dialog.getByRole('alert').innerText(), /services\/payments.json/)
    assert(await button('Select Payments').isVisible())
    await dialog.locator('input[webkitdirectory]').setInputFiles(folder)
    await button('system.json').click()
    await button('Zoom in').click()
    await button('Select Payments').click()
    // Force overflow even for the small fixture. A transient read error should leave this view intact.
    const canvas = dialog.getByRole('region', { name: 'Project diagram' })
    await page.addStyleTag({ content: '.project__canvas { max-width: 190px; }' })
    const offset = await canvas.evaluate(view => {
      view.scrollLeft = 25
      return view.scrollLeft
    })
    assert(offset > 0)
    await page.evaluate(() => {
      const read = File.prototype.arrayBuffer
      File.prototype.arrayBuffer = async function () {
        if (this.name !== 'payments.json') return read.call(this)
        File.prototype.arrayBuffer = read
        throw new Error('Temporary read error')
      }
    })
    await page.keyboard.press('o')
    await button('Retry').waitFor()
    assert.match(await dialog.getByRole('alert').innerText(), /Could not read/)
    await button('Retry').click()
    await button('Select Card processor').waitFor()
    await button('Back').click()
    assert.equal(await button('Select Payments').getAttribute('aria-pressed'), 'true')
    assert.match(await dialog.innerText(), /125%/)
    assert.equal(await canvas.evaluate(view => view.scrollLeft), offset)
    await button('Open Payments').click()
    await button('Select Card processor').waitFor()
    await page.keyboard.press('Escape')
    await library.click()
    assert.deepEqual(await rows.allTextContents(), original)
    assert.deepEqual(errors, [])
  } finally {
    await page.close()
  }
}
