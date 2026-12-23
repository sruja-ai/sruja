import assert from 'node:assert/strict'
import { cardOf } from './smoke-review-return.mjs'

/** Navigate the restored Orders example using only keys, including nested review badges. */
export async function checkCanvasFocus(browser, url) {
  await checkReviewHighlight(browser, url)
  for (const width of [1440, 375]) {
    const page = await browser.newPage({ viewport: { width, height: 812 }, reducedMotion: 'reduce' })
    page.setDefaultTimeout(4000)
    const tab = browser.browserType().name() === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab'
    const press = key => page.keyboard.press(key)
    const reach = async (selector, backwards = false) => {
      for (let count = 0; count <= 16; count++) {
        if (await page.locator(selector + ':focus').count()) return count
        await press(backwards ? 'Shift+' + tab : tab)
      }
      assert.fail(`${width}px: could not reach ${selector}`)
    }
    const status = page.locator('.canvas > [role="status"][aria-live="polite"]')
    const selected = async selector => {
      assert.match(await page.locator(selector).getAttribute('aria-label'), /, not selected$/)
      await press('Enter')
      await page.locator(selector + '.selected').waitFor()
      const label = await page.locator(selector).getAttribute('aria-label')
      assert.match(label, /, selected$/)
      assert.equal(await status.textContent(), label)
      assert.equal(await page.locator('.block__rename').count(), 0, 'Enter renamed a different block')
    }
    const clear = async () => {
      await press('Escape')
      await page.locator('.react-flow__node.selected, .react-flow__edge.selected').first().waitFor({ state: 'detached' })
      assert.equal(await status.textContent(), 'Nothing selected')
      assert(await page.locator('main.app__canvas:focus, .react-flow__node:focus, .react-flow__edge:focus').count(), 'Escape lost canvas focus')
    }

    try {
      await page.goto(url)
      await page.getByRole('button', { name: 'Try a review', exact: true }).click()
      await page.locator('.react-flow__node').nth(6).waitFor()
      await page.reload()
      await page.locator('.react-flow__node').nth(6).waitFor()
      await press(tab)
      if (width === 375) {
        await reach('[aria-label="More"]')
        await press('Enter')
        await reach('.popover button:has-text("Edit diagram")')
        await press('Enter')
        await reach('.skip-navigation button:first-child', true)
      }
      await press('Enter')
      await page.locator('main.app__canvas:focus').waitFor()

      const first = '.react-flow__node[data-id="lb1"]'
      const second = '.react-flow__node[data-id="svc1"]'
      const edge = '.react-flow__edge[data-id="e6"]'
      const tabs = await reach(first)
      await selected(first)
      await reach(second)
      await selected(second)
      const back = await reach(edge, true)
      await selected(edge)
      await clear()
      await reach(first)
      await selected(first)
      await reach(second)
      await press('F2')
      await page.locator('#rename-svc1:focus').waitFor()
      await press('Escape')
      await page.locator(second + ':focus').waitFor()
      await clear()
      await reach(first, true)
      await selected(first)
      await press('F2')
      await page.locator('#rename-lb1:focus').waitFor()
      await press('Escape')
      await page.locator(first + ':focus').waitFor()
      await clear()
      await reach(second)
      await selected(second)
      await reach('.block__badge')
      await clear()
      await reach(second)
      await selected(second)
      await press('ContextMenu')
      await page.locator('.context-menu [role="menuitem"]:focus').waitFor()
      const items = page.locator('.context-menu [role="menuitem"]')
      await press('ArrowDown')
      assert(await items.nth(1).evaluate(item => item === document.activeElement))
      await press('ArrowUp')
      await press('Escape')
      await page.locator(second + ':focus').waitFor()
      await press('Enter')
      await page.locator('.topbar__diagram').filter({ hasText: 'Orders API, inside' }).waitFor()
      console.info(`Canvas at ${width}px: ${tabs} Tabs from the canvas to the first block, ${back} Shift+Tabs from the second block to the last connection`)
    } finally {
      await page.close()
    }
  }
}

export async function checkReviewHighlight(browser, url) {
  for (const [colorScheme, width] of [['dark', 1440], ['light', 1440], ['dark', 375]]) {
    const hasTouch = width === 375
    const page = await browser.newPage({ viewport: { width, height: 812 }, colorScheme, reducedMotion: 'reduce', hasTouch })
    page.setDefaultTimeout(5000)
    const activate = locator => hasTouch ? locator.tap() : locator.click()
    const nodes = page.locator('.react-flow__node')
    const edges = page.locator('.react-flow__edge')
    const dimmed = page.locator('.react-flow :is(.react-flow__node, .react-flow__edge).is-dimmed')
    const opacity = locator => locator.evaluate(element => Number(getComputedStyle(element).opacity))
    try {
      await page.goto(url)
      await activate(page.getByRole('button', { name: 'Try a review', exact: true }))
      await page.locator(`html[data-theme="${colorScheme}"]`).waitFor()
      await nodes.nth(6).waitFor()
      assert.equal(await dimmed.count(), 0)

      const email = cardOf(page, 'What happens when the downstream hangs?', 'Notification service → Email provider')
      await activate(email.locator('.finding__main'))
      if (hasTouch) await page.locator('#inspector-panel').waitFor({ state: 'hidden' })
      const focusedEdge = page.locator('.react-flow__edge.selected:not(.is-dimmed)')
      await focusedEdge.waitFor()
      assert.equal(await opacity(focusedEdge), 1)
      for (const name of ['Notification service', 'Email provider']) {
        assert.equal(await opacity(nodes.filter({ has: page.getByText(name, { exact: true }) })), 1)
      }
      for (const kind of ['node', 'edge']) {
        const selector = `.react-flow__${kind}.is-dimmed`
        await page.waitForFunction((selector) => {
          const unrelated = document.querySelector(selector)
          return unrelated && Number(getComputedStyle(unrelated).opacity) < 0.5
        }, selector)
        assert.equal(await page.locator(selector).first().evaluate(element => element.getAnimations().length), 0)
      }

      if (hasTouch) await activate(page.getByRole('button', { name: 'Review panel', exact: true }))
      const block = cardOf(page, 'What happens when this instance dies?', 'Orders API').locator('.finding__main')
      if (hasTouch) await activate(block)
      else {
        await block.press('Enter')
        assert(await block.evaluate(element => document.activeElement === element))
      }
      if (hasTouch) await page.locator('#inspector-panel').waitFor({ state: 'hidden' })
      const focusedNode = page.locator('.react-flow__node.selected')
      await page.waitForFunction(() => {
        const node = document.querySelector('.react-flow__node.selected')
        return node && getComputedStyle(node).opacity === '1'
      })
      assert.match(await focusedNode.getAttribute('aria-label'), /^Orders API,/)
      assert.equal(await opacity(focusedNode), 1)
      assert.equal(await dimmed.count(), await nodes.count() + await edges.count() - 1)

      await page.keyboard.press('Escape')
      await focusedNode.waitFor({ state: 'detached' })
      await dimmed.first().waitFor({ state: 'detached' })
      await page.reload()
      await nodes.nth(6).waitFor()
      assert.equal(await dimmed.count(), 0)
      console.info(`Review canvas highlight at ${width}px in ${colorScheme} with reduced motion`)
    } finally {
      await page.close()
    }
  }
}
