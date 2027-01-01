import assert from 'node:assert/strict'
import { resumeIfLanded } from './smoke-landing.mjs'
import { checkMoreScroll } from './smoke-more-scroll.mjs'

/** Check the hit target before tapping. Playwright would otherwise scroll a hidden Close into view. */
export async function checkMobileDialogs(browser, url) {
  for (const [width, height] of [[320, 568], [375, 667], [667, 375]]) {
    const page = await browser.newPage({
      viewport: { width, height },
      hasTouch: true,
      reducedMotion: 'reduce',
      isMobile: browser.browserType().name() !== 'firefox',
    })
    page.setDefaultTimeout(5000)
    const button = name => page.getByRole('button', { name, exact: typeof name === 'string' })
    const dialog = page.getByRole('dialog').last()
    const close = dialog.getByRole('button', { name: 'Close', exact: true })
    async function dismiss(name, scrollSelector) {
      if (name === 'Export') await page.getByRole('dialog', { name: /Export/ }).waitFor()
      await close.waitFor()
      if (scrollSelector) {
        const scrolled = await dialog.locator(scrollSelector).evaluate(body => {
          body.scrollTop = body.scrollHeight
          return body.scrollTop
        })
        assert(scrolled > 0, name + ' needs a long fixture')
      }
      // A dialog replacing another (e.g. Export replacing More) can briefly detach mid-swap; wait for a stable box.
      let bounds = null
      let lastKey = ''
      for (let attempt = 0; attempt < 40; attempt++) {
        const current = await dialog.boundingBox().catch(() => null)
        if (current && current.width > 0 && current.height > 0) {
          const key = `${current.x.toFixed(1)},${current.y.toFixed(1)},${current.width.toFixed(1)},${current.height.toFixed(1)}`
          if (key === lastKey) {
            bounds = current
            break
          }
          lastKey = key
        } else {
          lastKey = ''
        }
        await page.waitForTimeout(50)
      }
      assert(bounds !== null, JSON.stringify({ width, name, bounds }))
      assert(bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= width + 1 &&
        bounds.y + bounds.height <= height + 1, JSON.stringify({ width, name, bounds }))
      await page.waitForFunction(() => {
        const target = document.querySelector('[role="dialog"] button[aria-label="Close"]')
        if (!target) return false
        const box = target.getBoundingClientRect()
        return box.width >= 44 && box.height >= 44 && box.left >= 0 && box.right <= innerWidth &&
          box.top >= 0 && box.bottom <= innerHeight &&
          target.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
      })
      await close.tap()
      await dialog.waitFor({ state: 'hidden' })
    }

    try {
      await page.goto(url + '?example=orders')
      await resumeIfLanded(page)
      const library = button(/Library/)
      assert.equal(await library.count(), 1)
      const target = await library.boundingBox()
      assert(target.width >= 44 - 0.001 && target.height >= 44 - 0.001, JSON.stringify({ width, target }))
      // The bar's own name opens the Library (its mark sits inside it on a phone, where no separate logo stands).
      await library.tap()
      await dismiss('Library', '.dialog__body')
      await button('More').tap()
      await dismiss('More', '.popover__body')
      await button('More').tap()
      await button(/^Export/).tap()
      await dismiss('Export')
      await page.keyboard.press(browser.browserType().name() === 'webkit' ? 'Meta+k' : 'Control+k')
      await page.locator('#system-search').fill('order')
      await dismiss('Search')
      await page.reload()
      await button(/Library/).tap()
      await dismiss('Library after reload')
      if (width < 600) {
        await button('More').tap()
        await button('Edit diagram').tap()
        await button('More').tap()
        await dismiss('More in edit mode')
        await button('More').tap()
        await button('View only').tap()
      }
    } finally {
      await page.close()
    }
  }
  await checkMoreScroll(browser, url)
}

/** The control that has the focus, and whether it is what stands at its centre: a panel open over the canvas hides what is under it. */
async function focusedControl(page) {
  return page.evaluate(() => {
    const element = document.activeElement
    if (!element || element === document.body) return { name: 'body', shown: false }
    const { x, y, width, height } = element.getBoundingClientRect()
    const top = document.elementFromPoint(x + width / 2, y + height / 2)
    return {
      name: (element.getAttribute('aria-label') ?? element.textContent ?? '').trim(),
      shown: top === element || (top !== null && element.contains(top)),
    }
  })
}

/** Add a scenario in the Export sheet, pressed with the keys, hands the focus to the Flows tab it opens. Closed with the keys, the sheet
 * gives the focus back to More, and from there Tab goes through the controls of the canvas that the open panel covers (#1471). */
export async function checkExportScenarioFocus(browser, url) {
  for (const [width, height] of [[375, 667], [320, 568]]) {
    const at = `${width}px`
    const context = await browser.newContext({
      viewport: { width, height },
      hasTouch: true,
      reducedMotion: 'reduce',
      isMobile: browser.browserType().name() !== 'firefox',
    })
    const page = await context.newPage()
    page.setDefaultTimeout(5000)
    try {
      await page.goto(url)
      await page.locator('#empty-add-block').tap()
      await page.locator('#quick-add-name').fill('Orders')
      await page.locator('.quick-add__controls .button--primary').tap()
      await page.locator('.react-flow__node').first().waitFor()
      await page.getByRole('button', { name: 'More', exact: true }).tap()
      await page.getByRole('button', { name: /^Export/ }).tap()
      const sheet = page.getByRole('dialog', { name: /Export/ })
      await sheet.waitFor()
      const format = sheet.getByRole('radio', { name: 'Animated SVG', exact: true })
      await format.tap()
      await format.focus()
      await page.keyboard.press('Tab')
      assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), 'Add a scenario', `${at}: Tab from the format does not reach Add a scenario`)
      await page.keyboard.press('Enter')
      await sheet.waitFor({ state: 'hidden' })
      // The body of the Flows tab is loaded on demand, and until it is drawn a Tab from the panel goes past it. The stops are
      // read once the panel has settled, as a person's presses would be.
      await page.getByRole('button', { name: 'Record a scenario', exact: true }).waitFor()
      // The focus is given on the frame after the sheet has gone and the panel is drawn.
      await page.waitForFunction(() => document.activeElement?.id === 'tab-flows', null, { timeout: 3000 }).catch(() => {})
      const stops = [await focusedControl(page)]
      for (let press = 1; press <= 4 && stops.at(-1).name !== 'Record a scenario'; press++) {
        await page.keyboard.press('Tab')
        stops.push(await focusedControl(page))
      }
      assert.equal(stops[0].name, 'Flows', `${at}: the focus after Add a scenario is on ${JSON.stringify(stops[0])}, not the Flows tab`)
      assert.equal(stops.at(-1).name, 'Record a scenario', `${at}: Record a scenario is not reached in four presses: ${JSON.stringify(stops.map((stop) => stop.name))}`)
      const covered = stops.filter((stop) => !stop.shown)
      assert.deepEqual(covered, [], `${at}: stops the panel covers`)
    } finally {
      await context.close()
    }
  }
}
