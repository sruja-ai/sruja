import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { chromium } from 'playwright'

const vite = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false } })
let browser
try {
  await vite.listen()
  browser = await chromium.launch()
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: width === 390 ? 844 : 900 }, reducedMotion: 'reduce', hasTouch: width === 390 })
    page.setDefaultTimeout(8000)
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    await page.goto(vite.resolvedUrls.local[0] + '?example=payments-platform')
    await page.locator('.ovpage, .react-flow__node').first().waitFor()
    const entry = page.locator('.all-systems-link:visible').first()
    if (!await entry.isVisible()) await page.locator('#topbar-overview').click()
    await entry.click()
    const systems = page.locator('.systems-page')
    await systems.locator('.queue__line').first().waitFor()
    if (process.env.SYSTEMS_SCREEN) await page.screenshot({ path: process.env.SYSTEMS_SCREEN + width + '.png' })
    assert.ok(await systems.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
    await systems.locator('.queue summary').click()
    const blockers = systems.locator('.queue__filter').filter({ hasText: 'Proven blockers' })
    await blockers.click()
    assert.equal(await systems.locator('.queue__reason').filter({ hasText: 'proven blocker' }).count(), 0)
    await blockers.click()
    assert.ok(await systems.locator('.queue__reason').filter({ hasText: 'proven blocker' }).count())
    await systems.getByText('Plan peak traffic').click()
    await systems.getByLabel('Peak multiplier').selectOption('5')
    await systems.getByText('Maintenance', { exact: true }).click()
    await systems.getByText('Plan peak traffic').click()
    assert.equal(await systems.getByLabel('Peak multiplier').inputValue(), '5')
    await page.keyboard.press('Escape')
    await systems.waitFor({ state: 'detached' })
    assert.ok(await entry.evaluate(el => el === document.activeElement))
    await entry.press('Enter')
    const reason = systems.locator('.queue__reason').filter({ hasText: 'proven blocker' }).last()
    const drawing = await reason.locator('xpath=ancestor::li').locator('.queue__drawing').innerText()
    if (width === 390) await reason.tap()
    else await reason.press('Enter')
    await systems.waitFor({ state: 'detached' })
    await page.locator('.lens-switch:visible button[aria-pressed=true]').filter({ hasText: 'Review' }).first().waitFor()
    assert.equal(await page.evaluate(async () => (await import('/src/state/diagrams.ts')).useDiagrams.getState().name), drawing)
    assert.deepEqual(errors, [])
    console.log(width, 'All systems, scenario retention and maintenance navigation')
    await page.close()
  }
} finally {
  await browser?.close()
  await vite.close()
}
