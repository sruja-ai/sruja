import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { chromium, webkit } from 'playwright'
import { resumeIfLanded } from './smoke-landing.mjs'

export async function checkStartHere(browser, url) {
  for (const example of ['hospital-appointments', 'payments-platform']) {
    for (const [width, height] of [[1440, 900], [390, 844]]) {
      const page = await browser.newPage({ viewport: { width, height }, hasTouch: width === 390, reducedMotion: 'reduce' })
      try {
        page.setDefaultTimeout(12000)
        await page.goto(new URL('?example=' + example, url).href)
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

          // The final four are in priority order. Three regroup by pack, so the next
          // question is no longer necessarily at the index of the one just removed.
          const dismiss = async (index, count) => {
            const control = cards.nth(index).getByRole('button', { name: /^Put this question aside/ }).first()
            await control.press('Enter')
            await page.waitForFunction(n => document.querySelectorAll('.review__group .finding').length === n, count - 1)
          }
          for (let n = keys.length - 3; n > 4; n--) await dismiss(n - 1, n)
          const retained = await cards.nth(1).getAttribute('data-question')
          const why = cards.nth(1).locator('.finding__why-toggle')
          if (await why.getAttribute('aria-expanded') !== 'true') await why.press('Enter')
          await dismiss(0, 4)
          assert.equal(await first.count(), 0)
          const next = cards.filter({ has: page.locator('.finding__main:focus') })
          assert.equal(await next.getAttribute('data-question'), retained)
          assert.equal(await next.locator('.finding__why-toggle').getAttribute('aria-expanded'), 'true')
          for (let n = 3; n > 0; n--) await dismiss(0, n)
          await page.locator('#tab-review:focus').waitFor()
        }
      } finally {
        await page.close()
      }
    }
  }
}

if (import.meta.main) {
  const vite = await createServer({ cacheDir: 'node_modules/.vite-939', server: { host: '127.0.0.1', port: 0, hmr: false } })
  let browser
  try {
    await vite.listen()
    browser = await (process.env.SMOKE_BROWSER === 'webkit' ? webkit : chromium).launch()
    await checkStartHere(browser, vite.resolvedUrls.local[0])
  } finally {
    await browser?.close()
    await vite.close()
  }
}
