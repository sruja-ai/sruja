import assert from 'node:assert/strict'
import { checkReviewNames } from './smoke-review-names.mjs'

/** Check arrival before any action that could scroll a hidden field into view. */
export async function checkReviewProperties(browser, url) {
  await checkReviewNames(browser, url)
  for (const viewport of [{ width: 400, height: 681 }, { width: 1440, height: 900 }]) {
    const touch = viewport.width === 400
    const page = await browser.newPage({ viewport, hasTouch: touch, reducedMotion: 'reduce' })
    page.setDefaultTimeout(5000)
    const activate = locator => touch ? locator.tap() : locator.click()
    try {
      await page.goto(url)
      await activate(page.getByRole('button', { name: 'Try a review', exact: true }))
      const finding = page.locator('.finding').filter({ hasText: 'What happens when this instance dies?' })
      await activate(finding.locator('.finding__why-toggle'))
      await activate(finding.locator('.finding__main'))
      const open = finding.getByRole('button', { name: 'Open the properties of Orders API' })
      await open.evaluate(el => el.scrollIntoView({ block: 'start' }))
      const panel = page.locator('#inspector-panel')
      assert(await panel.evaluate(el => el.scrollTop > 0), 'Review must be scrolled before switching')
      await activate(open)
      const group = panel.locator('[data-review-field]')
      const instances = group.getByLabel(/^Instances/).first()
      await instances.waitFor()
      assert.equal(await instances.inputValue(), '1')
      const identity = group.getByText('Orders API', { exact: true })
      await identity.waitFor()
      assert.equal(await identity.evaluate(el => el.tabIndex), -1, 'A short name must not add a tab stop')
      await page.waitForFunction(([name, input]) => {
        const visible = el => {
          const box = el.getBoundingClientRect()
          return el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
        }
        return visible(name) && visible(input)
      }, [await identity.elementHandle(), await instances.elementHandle()])
      await instances.fill('2')
      await instances.press('Tab')
      await activate(group.getByRole('button', { name: 'Back to review' }))
      await page.locator('.finding').first().waitFor()
      assert.equal(await finding.count(), 0)
      await page.reload()
      const service = page.locator('.react-flow__node').filter({ hasText: 'Orders API' })
      await service.getByText(/2 instances/).waitFor({ state: 'attached' })
    } finally {
      await page.close()
    }
  }
}
