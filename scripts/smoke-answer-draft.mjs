import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { chromium, webkit } from 'playwright'
import { resumeIfLanded } from './smoke-landing.mjs'

const WORDS = 'Accepted for now: the vendor guarantees failover.'

/** An answer being written survives Escape and closing the form, Cancel can be undone, and an answered blocker says it still blocks. */
export async function checkAnswerDraft(browser, url) {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: width === 390, reducedMotion: 'reduce' })
    try {
      page.setDefaultTimeout(12000)
      await page.goto(new URL('?example=hospital-appointments', url).href)
      await resumeIfLanded(page)
      await page.locator('.lens-switch').getByRole('button', { name: 'Questions', exact: true }).click()
      const open = page.locator('.review__group .finding[data-question*=":invariant:violated:"]').first()
      await open.waitFor()
      const key = await open.getAttribute('data-question')
      const card = page.locator(`[data-question=${JSON.stringify(key)}]`)
      const area = card.locator('textarea')
      const answer = card.locator('.finding__action--answer')

      await answer.click()
      await page.waitForFunction(() => document.activeElement?.tagName === 'TEXTAREA')
      await card.getByText('This still blocks checks until the design is changed.').waitFor()
      await page.keyboard.type(WORDS)
      await page.keyboard.press('Escape')
      assert.equal(await area.inputValue(), WORDS, `${width}px: Escape lost the answer`)
      if (process.env.SMOKE_SHOTS) await page.screenshot({ path: `${process.env.SMOKE_SHOTS}/answer-form-${width}.png` })

      await answer.click()
      await area.waitFor({ state: 'detached' })
      assert.match(await answer.innerText(), /Continue answer/)
      await answer.click()
      assert.equal(await area.inputValue(), WORDS, `${width}px: closing the form lost the answer`)

      await card.getByRole('button', { name: 'Cancel', exact: true }).click()
      await area.waitFor({ state: 'detached' })
      await page.locator('.toast', { hasText: 'Answer discarded.' }).getByRole('button', { name: 'Undo', exact: true }).click()
      assert.equal(await area.inputValue(), WORDS, `${width}px: Undo did not bring the answer back`)

      const blockers = () => page.locator('.review__blocker-jump').innerText()
      const before = await blockers()
      await card.getByRole('button', { name: 'Save answer', exact: true }).click()
      const answered = page.locator('.review__answered').locator(`[data-question=${JSON.stringify(key)}]`)
      await answered.getByText('Answered, but still blocks checks. Change the design to clear it.').waitFor()
      assert.equal(await blockers(), before, `${width}px: answering changed the number of blockers`)
      if (process.env.SMOKE_SHOTS) {
        await answered.scrollIntoViewIfNeeded()
        await page.screenshot({ path: `${process.env.SMOKE_SHOTS}/answered-${width}.png` })
      }
      console.log(`Answer draft at ${width}px: kept through Escape and closing, Cancel can be undone, and an answered blocker still blocks.`)
    } finally {
      await page.close()
    }
  }
}

if (import.meta.main) {
  const vite = await createServer({ cacheDir: `node_modules/.vite-answer-draft-${process.env.SMOKE_BROWSER ?? 'chromium'}`, server: { host: '127.0.0.1', port: 0, hmr: false } })
  let browser
  try {
    await vite.listen()
    browser = await (process.env.SMOKE_BROWSER === 'webkit' ? webkit : chromium).launch()
    await checkAnswerDraft(browser, vite.resolvedUrls.local[0])
  } finally {
    await browser?.close()
    await vite.close()
  }
}
