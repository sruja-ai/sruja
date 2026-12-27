import assert from 'node:assert/strict'
import { openExampleReview } from './smoke-review-return.mjs'

/** On a phone the properties panel starts hidden, so a tap on a block has to open it (#853). */
export async function checkPhoneProperties(browser, url) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' })
  page.setDefaultTimeout(5000)
  const panel = page.locator('#inspector-panel')
  const togglePanel = page.getByRole('button', { name: 'Review panel', exact: true })
  const block = page.locator('.react-flow__node').filter({ hasText: 'Orders API' })
  const selected = page.locator('.react-flow__node.selected')
  try {
    await page.goto(url)
    await openExampleReview(page, start => start.tap())
    if (await panel.isVisible()) await togglePanel.tap()
    await panel.waitFor({ state: 'hidden' })

    await block.tap()
    await panel.waitFor()
    assert.equal(await page.locator('#tab-properties').getAttribute('aria-selected'), 'true')
    const name = panel.getByLabel('Name', { exact: true })
    await name.waitFor()
    assert.equal(await name.inputValue(), 'Orders API')
    const box = await page.locator('.inspector').boundingBox()
    assert(box.x >= 0 && box.x + box.width <= 390.5, `the properties stand outside the phone: ${JSON.stringify(box)}`)

    await togglePanel.tap()
    await panel.waitFor({ state: 'hidden' })
    assert.equal(await selected.count(), 1, 'closing the panel lost the selection')
    // Only looking, the diagram is faded around the block: the pill or a second tap brings it back, and the next tap opens the properties.
    const showAll = page.getByRole('button', { name: 'Show all', exact: true })
    await page.locator('.canvas-block-focus').filter({ hasText: 'Focusing Orders API' }).waitFor()
    await showAll.tap()
    await selected.waitFor({ state: 'detached' })
    assert.equal(await page.locator('.react-flow__node.is-dimmed').count(), 0, 'Show all left the diagram faded')
    await block.tap()
    await panel.waitFor()
    await togglePanel.tap()
    await panel.waitFor({ state: 'hidden' })
    await block.tap()
    await selected.waitFor({ state: 'detached' })
    assert.equal(await panel.isVisible(), false, 'the tap that ended the focus opened the properties')
    await block.tap()
    await panel.waitFor()

    // A tab chosen straight after the tap stays chosen, once any wait for a double-tap is over.
    await page.getByRole('tab', { name: 'Flows' }).tap()
    await page.waitForTimeout(500)
    assert.equal(await page.getByRole('tab', { name: 'Flows' }).getAttribute('aria-selected'), 'true', 'the reader was taken back to the properties')

    // The panel opened by a tap is not remembered, so the diagram is on show on the next visit.
    await page.reload()
    await block.waitFor()
    assert.equal(await panel.isVisible(), false, 'the panel covered the diagram after a reload')
    console.info('Phone properties: a tap on a block opens them, closing them keeps the block selected, and Show all or a second tap brings the full diagram back')
  } finally {
    await page.close()
  }
}
