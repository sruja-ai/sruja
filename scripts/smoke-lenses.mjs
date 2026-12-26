import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { chromium } from 'playwright'

const vite = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false } })
let browser
try {
  await vite.listen()
  browser = await chromium.launch()
  const base = vite.resolvedUrls.local[0]
  for (const [width, height] of [[1440, 900], [1024, 768], [390, 844]]) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: width === 390, reducedMotion: 'reduce' })
    page.setDefaultTimeout(5000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    const lens = name => page.locator('.lens-switch').getByRole('button', { name, exact: true })
    async function verify(name) {
      await page.locator('.lens-switch [aria-pressed=true]').filter({ hasText: name }).waitFor()
      assert.equal(new URL(page.url()).searchParams.get('lens'), name.toLowerCase())
      assert.equal(await page.evaluate(() => document.body.scrollWidth <= innerWidth), true)
      const selected = await page.evaluate(async () => (await import('/src/state/ui.ts')).useUi.getState().selected.nodes)
      assert.deepEqual(selected, ['platform'])
    }
    await page.goto(base)
    await page.locator('.canvas-empty').waitFor()
    assert.equal(await page.locator('.inspector').count(), 0)
    const add = page.locator('#canvas-add-button')
    if (width === 390) {
      assert.equal(await add.count(), 0)
      await page.getByRole('button', { name: 'More', exact: true }).tap()
      await page.getByRole('button', { name: 'Edit diagram', exact: true }).tap()
    }
    await add.press('Enter')
    const search = page.locator('#quick-add-search')
    await search.fill('database')
    await search.press('Escape')
    await page.locator('#canvas-add-button:focus').waitFor()
    await add.click()
    await search.fill('database')
    await search.press('Enter')
    await page.locator('.react-flow__node.selected').first().waitFor()
    if (width !== 390) {
      if (width === 1440) await page.locator('.inspector #tab-properties[aria-selected=true]').waitFor()
      await add.click()
      await search.fill('queue')
      await page.locator('#quick-add-list li').first().dragTo(page.locator('.react-flow__pane'), { targetPosition: { x: 180, y: 420 } })
      await page.locator('.react-flow__node').nth(1).waitFor()
      await search.waitFor({ state: 'hidden' })
    }
    await page.goto(base + '?example=payments-platform&d=pay-top&b=platform')
    await page.locator('.react-flow__node.selected').first().waitFor()
    await lens('About').click()
    await verify('About')
    await page.locator('.inspector #tab-properties[aria-selected=true]').waitFor()
    await lens('Questions').click()
    await verify('Questions')
    await page.locator('.inspector #tab-review[aria-selected=true]').waitFor()
    await lens('Changes').click()
    await verify('Changes')
    await page.locator('.changes-panel').waitFor()
    if (process.env.LENS_SCREENSHOTS) await page.screenshot({ path: process.env.LENS_SCREENSHOTS + '/' + width + '.png' })
    await page.goBack()
    await verify('Questions')
    await page.goBack()
    await verify('About')
    await page.goForward()
    await verify('Questions')
    await page.goForward()
    await verify('Changes')
    await page.locator('#topbar-overview').click()
    await page.locator('.ovpage').waitFor()
    await lens('Changes').click()
    await page.locator('.ovpage .changes-panel').waitFor()
    await verify('Changes')
    await page.reload()
    await page.locator('.ovpage .changes-panel').waitFor()
    await lens('Questions').click()
    await page.locator('#overview-panel-review').waitFor()
    await page.goBack()
    await page.locator('.ovpage .changes-panel').waitFor()
    assert.deepEqual(errors, [])
    console.log(width, 'blank, selection, lens history and overview reload')
    await page.close()
  }
} finally {
  await browser?.close()
  await vite.close()
}
