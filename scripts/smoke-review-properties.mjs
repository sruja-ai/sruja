import assert from 'node:assert/strict'
import { checkReviewNames } from './smoke-review-names.mjs'
import { cardOf, openExampleReview } from './smoke-review-return.mjs'

/** "Choose checks" goes away with the review, so the focus goes to the tab of the properties it opens, with nothing selected. */
async function checkChangePacks(browser, url) {
  for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
    const touch = viewport.width === 390
    const page = await browser.newPage({ viewport, hasTouch: touch, reducedMotion: 'reduce' })
    page.setDefaultTimeout(5000)
    try {
      await page.goto(url)
      await openExampleReview(page, start => touch ? start.tap() : start.click())
      const change = page.getByRole('button', { name: 'Choose checks', exact: true })
      const ways = { Enter: () => change.press('Enter'), Space: () => change.press('Space'), pointer: () => touch ? change.tap() : change.click() }
      for (const [way, press] of Object.entries(ways)) {
        if (!touch) {
          await page.locator('.react-flow__node').filter({ hasText: 'Orders API' }).click()
          await page.locator('.react-flow__node.selected').waitFor()
          await page.locator('#tab-review').click()
        }
        await change.waitFor()
        await press()
        await page.locator('#tab-properties:focus').waitFor().catch(() => assert.fail(`"Choose checks" by ${way} at ${viewport.width} px left the focus outside the properties`))
        await page.getByRole('region', { name: 'Packs' }).waitFor()
        assert.equal(await page.locator('.react-flow__node.selected').count(), 0, 'the selection was kept')
        await page.locator('#tab-review').click()
      }
    } finally {
      await page.close()
    }
  }
}

/** Bringing a low setting into view scrolls its own panel. The workspace around the panels hides its overflow, so a person could not scroll it back. */
async function checkWorkspaceStaysStill(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 600 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(5000)
  try {
    await page.goto(url)
    await openExampleReview(page, start => start.click())
    const finding = cardOf(page, 'What happens when the downstream hangs?', 'Notification service → Email provider')
    await finding.locator('.finding__main').click()
    await finding.locator('.finding__open').click()
    await page.locator('#inspector-panel [data-review-field] input:focus').first().waitFor()
    const { moved, spare } = await page.locator('.app__body').evaluate(body => ({ moved: body.scrollTop, spare: body.scrollHeight - body.clientHeight }))
    assert.equal(moved, 0, `opening a setting moved the whole workspace up by ${moved}px`)
    assert.equal(spare, 0, `something in a panel makes the workspace ${spare}px taller than it shows`)
  } finally {
    await page.close()
  }
}

/** Check arrival before any action that could scroll a hidden field into view. */
export async function checkReviewProperties(browser, url) {
  await checkReviewNames(browser, url)
  await checkChangePacks(browser, url)
  await checkWorkspaceStaysStill(browser, url)
  for (const viewport of [{ width: 400, height: 681 }, { width: 1440, height: 900 }]) {
    const touch = viewport.width === 400
    const page = await browser.newPage({ viewport, hasTouch: touch, reducedMotion: 'reduce' })
    page.setDefaultTimeout(5000)
    const activate = locator => touch ? locator.tap() : locator.click()
    try {
      await page.goto(url)
      await openExampleReview(page, activate)
      const finding = cardOf(page, 'What happens when this instance dies?', 'Orders API')
      await activate(finding.locator('.finding__why-toggle'))
      await activate(finding.locator('.finding__main'))
      if (touch) {
        // On a phone the review covers the canvas, so a press on the card put it away. The block is on show, with nothing over it.
        await page.locator('#inspector-panel').waitFor({ state: 'hidden' })
        const block = page.locator('.react-flow__node.selected')
        await block.waitFor()
        assert.equal(await block.filter({ hasText: 'Orders API' }).count(), 1, 'another block than the one asked about is picked out')
        const shown = await block.boundingBox()
        assert(shown && shown.x >= -0.5 && shown.y >= -0.5 && shown.x + shown.width <= viewport.width + 0.5 && shown.y + shown.height <= viewport.height + 0.5, `the block is not on show: ${JSON.stringify(shown)}`)
        assert(await block.evaluate(el => {
          const box = el.getBoundingClientRect()
          return el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
        }), 'something is drawn over the block')
        // The bar brings the review back, on the same card, with the block still picked.
        await activate(page.getByRole('button', { name: 'Review panel', exact: true }))
        await page.locator('#inspector-panel').waitFor()
      }
      const open = finding.getByRole('button', { name: 'Open the properties of Orders API' })
      await open.evaluate(el => el.scrollIntoView({ block: 'start' }))
      const panel = page.locator('#inspector-panel')
      assert(await panel.evaluate(el => el.scrollTop > 0), 'Review must be scrolled before switching')
      await activate(open)
      const group = panel.locator('[data-review-field]')
      const instances = group.getByLabel(/^Instances/).first()
      await instances.waitFor()
      assert.equal(await instances.inputValue(), '1')
      // The card that was pressed is gone, so the field holds the focus, for a pointer and a finger as for the keys (#649).
      await page.waitForFunction((input) => document.activeElement === input, await instances.elementHandle())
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
      // The field keeps a draft until it is left: Enter commits the edit before the way back is taken.
      await instances.press('Enter')
      // A pointer and a touch take the bar at the top of the properties; the keyboard's way back is the field's own, which
      // the keyboard walk follows.
      await activate(panel.locator('.review-return').getByRole('button', { name: 'Back to review' }))
      await page.locator('.finding').first().waitFor()
      assert.equal(await finding.count(), 0)
      await page.reload()
      const service = page.locator('.react-flow__node').filter({ hasText: 'Orders API' })
      await service.getByText(/2 instances/).waitFor({ state: 'attached' })

      // A question that names no field opens the properties at their top, with the focus on their tab, and the review is come back to on its card.
      if (!(await panel.isVisible())) await activate(page.getByRole('button', { name: 'Review panel', exact: true }))
      const loose = cardOf(page, 'What happens if the write and the event disagree?', 'Orders API')
      await activate(loose.locator('.finding__why-toggle'))
      await activate(loose.locator('.finding__open'))
      await page.locator('#tab-properties:focus').waitFor()
      assert.equal(await panel.locator('[data-review-field]').count(), 0)
      await page.keyboard.press('ArrowLeft')
      await page.locator('#tab-context:focus').waitFor()
      await page.keyboard.press('ArrowLeft')
      await page.waitForFunction((card) => card.contains(document.activeElement), await loose.elementHandle())
    } finally {
      await page.close()
    }
  }
}
