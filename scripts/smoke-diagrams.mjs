import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { chromium } from 'playwright'

const vite = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false } })
let browser
try {
  await vite.listen()
  browser = await chromium.launch()
  for (const [width, height] of [[1440, 900], [1024, 768], [390, 844]]) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: width === 390, reducedMotion: 'reduce' })
    page.setDefaultTimeout(4000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(vite.resolvedUrls.local[0] + '?example=payments-platform')
    if (width !== 390) await page.locator('#topbar-overview').click()
    await page.locator('.ovpage').waitFor()
    const sidebar = page.locator('.diagram-sidebar')
    const toggle = page.locator('#diagrams-toggle')
    if (!await sidebar.isVisible()) await toggle.click()
    const lines = sidebar.locator('.map-tree__line')
    await lines.first().waitFor()
    assert.equal(await lines.count(), 4)
    assert.equal((await sidebar.boundingBox()).width, 264)
    for (const theme of ['light', 'dark', 'projector']) {
      await page.evaluate(async theme => (await import('/src/state/ui.ts')).useUi.getState().setTheme(theme), theme)
      await page.waitForFunction(theme => document.documentElement.dataset.theme === theme, theme)
      const rows = await lines.evaluateAll(nodes => nodes.map(row => [row.offsetHeight, row.querySelectorAll('.map-tree__status').length]))
      console.log(width, theme, rows)
      if (process.env.DIAGRAM_SCREENSHOTS) await page.screenshot({ path: process.env.DIAGRAM_SCREENSHOTS + '/' + width + '-' + theme + '.png' })
      assert.ok(rows.every(([h, n]) => h === (width === 390 ? 44 : 32) && n <= 1))
      assert.equal(await page.evaluate(() => document.body.scrollWidth <= innerWidth), true)
    }
    if (width >= 1100) {
      const grip = sidebar.getByRole('separator', { name: 'Diagrams width' })
      await grip.press('End')
      assert.equal((await sidebar.boundingBox()).width, 360)
      await grip.press('Home')
      assert.equal((await sidebar.boundingBox()).width, 240)
      await grip.press('ArrowRight')
      await page.reload()
      await page.locator('.ovpage').waitFor()
      assert.equal((await sidebar.boundingBox()).width, 248)
    } else {
      assert.equal((await page.locator('.ovpage').boundingBox()).width, width)
    }
    await lines.first().focus()
    await page.keyboard.press('ArrowDown')
    await lines.nth(1).and(page.locator(':focus')).waitFor()
    await page.keyboard.press('Shift+F10')
    await sidebar.locator('.map-tree__metadata').waitFor()
    await page.keyboard.press('Escape')
    await page.keyboard.press('Enter')
    await page.locator('.ovpage').waitFor({ state: 'hidden' })
    if (width >= 1100) {
      await page.goBack()
      await page.locator('.ovpage').waitFor()
      await lines.nth(1).and(page.locator('[tabindex="0"]')).waitFor()
    }
    if (await sidebar.isVisible()) await toggle.click()
    await sidebar.waitFor({ state: 'hidden' })
    await toggle.click()
    await sidebar.waitFor()
    await sidebar.locator('#map-filter').fill('ledger')
    await page.keyboard.press('Escape')
    assert.equal(await sidebar.locator('#map-filter').inputValue(), '')
    await page.keyboard.press('Escape')
    await sidebar.waitFor({ state: 'hidden' })
    assert.deepEqual(errors, [])
    await page.close()
  }
} finally {
  await browser?.close()
  await vite.close()
}
