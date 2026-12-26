import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { chromium, webkit } from 'playwright'
import { resumeIfLanded } from './smoke-landing.mjs'

const vite = await createServer({ cacheDir: 'node_modules/.vite-939', server: { host: '127.0.0.1', port: 0, hmr: false } })
let browser
try {
  await vite.listen()
  browser = await (process.env.SMOKE_BROWSER === 'webkit' ? webkit : chromium).launch()
  for (const example of ['hospital-appointments', 'payments-platform']) {
    for (const [width, height] of [[1440, 900], [390, 844]]) {
      const page = await browser.newPage({ viewport: { width, height }, hasTouch: width === 390, reducedMotion: 'reduce' })
      page.setDefaultTimeout(12000)
      await page.goto(vite.resolvedUrls.local[0] + '?example=' + example)
      await resumeIfLanded(page)
      await page.locator('.lens-switch').getByRole('button', { name: 'Questions', exact: true }).click()
      await page.locator('.review').first().waitFor()
      const cards = page.locator('.review__group .finding')
      const first = page.getByRole('region', { name: 'Start here' })
      const keys = await cards.evaluateAll(items => items.map(item => item.dataset.question))
      console.log(example, width, keys.length)
      assert.equal(keys.length, example === 'hospital-appointments' ? 25 : 2)
      if (example === 'hospital-appointments') {
        assert.match(keys[0], /:invariant:violated:/)
        assert.equal(new Set(keys.slice(0, 3).map(key => key.split(':')[1])).size, 3)
      }
      assert.equal(new Set(keys).size, keys.length)
      assert.equal(await first.locator('.finding').count(), keys.length > 3 ? 3 : 0)
      if (keys.length > 3) {
        const jump = page.locator('.review__blocker-jump')
        const blockers = keys.flatMap((key, index) => key.includes(':invariant:violated:') ? [index] : [])
        assert.equal(blockers.length, 7)
        for (const index of [...blockers, 0]) {
          await jump.click()
          await cards.nth(index).locator('.finding__main:focus').waitFor()
        }
        const button = first.getByRole('button', { name: /^Put this question aside/ }).first()
        await button.focus()
        await button.press('Enter')
        await page.waitForFunction(n => document.querySelectorAll('.review__group .finding').length === n, keys.length - 1)
        const focused = () => cards.first().locator('.finding__main').evaluate(el => el === document.activeElement)
        assert(await focused())
        assert.match(await jump.getAttribute('aria-label'), /First:/)
        await first.locator('.finding__action--answer').first().click()
        await first.locator('textarea').fill('Checked this with the team')
        await first.getByRole('button', { name: 'Save answer' }).press('Enter')
        await page.waitForFunction(n => document.querySelectorAll('.review__group .finding').length === n, keys.length - 2)
        assert(await focused())
        assert.equal(await first.locator('.finding').count(), 3)
        // A separate edit after leaving the list must not return focus to a card.
        await cards.first().locator('.finding__main').evaluate(el => el.blur())
        await first.getByRole('button', { name: /^Put this question aside/ }).first().evaluate(el => el.click())
        await page.waitForFunction(n => document.querySelectorAll('.review__group .finding').length === n, keys.length - 3)
        assert(await page.evaluate(() => document.activeElement === document.body))
      }
      await page.close()
    }
  }
} finally {
  await browser?.close()
  await vite.close()
}
