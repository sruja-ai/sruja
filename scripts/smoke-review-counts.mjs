// Exercise the public examples in the editor and the whole-system overview.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const vite = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false } })
let browser
try {
  await vite.listen()
  browser = await chromium.launch()
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    for (const [id, total, local] of [
      ['payments-platform', '23 questions in 35 places', '2 questions in 4 places'],
      ['hospital-appointments', '25 questions in 70 places', '25 questions in 70 places'],
    ]) {
      const page = await browser.newPage({ viewport: { width, height }, hasTouch: width === 390, reducedMotion: 'reduce' })
      page.setDefaultTimeout(5000)
      const errors = []
      page.on('pageerror', e => errors.push(e.message))
      await page.goto(vite.resolvedUrls.local[0] + '?example=' + id)
      if (width === 390) await page.locator('.ovpage__switch').tap()
      await page.locator('.statusbar').filter({ hasText: total }).waitFor()
      assert((await page.locator('.statusbar').innerText()).includes(local))
      if (width === 390) await page.locator('#review-trigger').tap()
      await page.locator('.review__summary').filter({ hasText: local }).waitFor()
      await page.getByText('Whole system', { exact: true }).first().click()
      await page.locator('.review__summary').filter({ hasText: total }).waitFor()
      await page.getByRole('button', { name: 'Review panel', exact: true }).click()
      if (width === 390) await page.locator('#diagrams-toggle').tap()
      await page.locator('.map-panel__hint').filter({ hasText: total }).waitFor()
      await page.locator('.map-tree__name').first().waitFor()
      if (width === 390) {
        await page.locator('#map-filter:focus').waitFor()
        await page.keyboard.press('Escape')
        await page.locator('.diagram-sidebar').waitFor({ state: 'hidden' })
      }
      await page.getByRole('button', { name: /^(System overview|Overview)$/i }).first().click()
      const tab = page.locator('.ovpage__tab').filter({ hasText: 'Review' })
      assert.equal(await tab.locator('.ovpage__tab-count').getAttribute('title'), total)
      await tab.click()
      await page.locator('.overview__questions').filter({ hasText: total }).waitFor()
      assert.deepEqual(errors, [])
      console.log(width, id, total)
      await page.close()
    }
  }
} finally {
  await browser?.close()
  await vite.close()
}
