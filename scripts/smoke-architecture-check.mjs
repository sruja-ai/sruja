import assert from 'node:assert/strict'
import { libraryExample } from './smoke-landing.mjs'

/** Follow a file finding into a separate editor without losing the selected evidence. */
export async function checkArchitectureCheck(browser, url) {
  for (const width of [1440, 390, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: width === 390 ? 844 : 900 }, reducedMotion: 'reduce' })
    page.setDefaultTimeout(8000)
    try {
      await page.goto(new URL('?check=1', url).href)
      const sample = page.getByRole('button', { name: /Try a sample/ })
      await sample.click()
      const risk = page.getByRole('heading', { name: 'Startup readiness gap' })
      await risk.waitFor()
      await page.keyboard.press('Escape')
      assert.ok(await risk.isVisible(), 'Escape discarded the deployment result')
      const explore = page.getByRole('button', { name: /Explore in Sruja/ })
      if (width === 1280) {
        await page.locator('#ac-target').selectOption({ label: 'web' })
      } else if (width === 390) {
        await page.getByRole('button', { name: 'Check another' }).click()
        await page.locator('#ac-url:focus').waitFor()
        await page.locator('#ac-file').setInputFiles({
          name: 'orders.yaml', mimeType: 'text/yaml',
          buffer: Buffer.from('services:\n  web:\n    depends_on: [api]\n  api:\n    depends_on: [db]\n  db: {}'),
        })
        await page.locator('#ac-target').selectOption({ label: 'api' })
      }
      await explore.press('Enter')
      const panel = page.getByRole('tabpanel', { name: /Review/ })
      await panel.waitFor()
      const check = panel.getByRole('region', { name: 'Architecture Check' })
      await check.waitFor()
      const text = await check.innerText()
      if (width === 1280) {
        assert.match(text, /No dependent found in this file/)
        assert.doesNotMatch(text, /Startup readiness gap/)
        await check.getByRole('button', { name: 'Show on diagram' }).click()
        await page.locator('.react-flow__node.selected').filter({ hasText: 'web' }).waitFor()
        continue
      }
      assert.match(text, /Startup readiness gap/)
      assert.match(text, width === 390 ? /web waits for api/ : /backend waits for mongo/)
      assert.match(text, /depends_on/)
      assert.match(text, /service_healthy/)
      assert.match(await page.title(), width === 390 ? /orders/ : /nginx-flask-mongo/)
      await page.locator('.react-flow__node').nth(2).waitFor()
      assert.equal(await page.locator('.react-flow__edge.selected').count(), 0, 'the editor opened with connection editing controls')
      if (width === 1440) {
        const centres = await page.locator('.react-flow__node').evaluateAll(nodes => nodes.map(n => {
          const box = n.getBoundingClientRect()
          return box.top + box.height / 2
        }))
        assert.ok(Math.max(...centres) - Math.min(...centres) < 2, 'the imported chain is staggered')
      }
      await check.getByRole('button', { name: /Show on diagram/ }).click()
      await page.locator('.react-flow__edge.selected').first().waitFor()
      if (width === 390) {
        await panel.waitFor({ state: 'hidden' })
      } else {
        await (await libraryExample(page)).click()
        await page.locator('.react-flow__node').nth(6).waitFor()
        await page.getByRole('button', { name: 'Skip to review' }).press('Enter')
        await panel.waitFor()
        assert.equal(await check.count(), 0, 'the deployment finding followed a different diagram')
      }
    } finally {
      await page.close()
    }
  }
}
