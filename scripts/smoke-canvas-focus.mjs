import assert from 'node:assert/strict'
import { libraryExample, resumeIfLanded } from './smoke-landing.mjs'
import { cardOf, openExampleReview } from './smoke-review-return.mjs'

/** Navigate the restored Orders example using only keys, including nested review badges. */
export async function checkCanvasFocus(browser, url) {
  await checkReviewHighlight(browser, url)
  await checkLayerJump(browser, url)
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
      // Straight horizontal SVG edges have height 0 when labels and advisory badges hide at low zoom.
      await page.locator(selector + '.selected').waitFor({ state: 'attached' })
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
      await (await libraryExample(page)).click()
      // The example opens as the system overview on a phone-sized screen (#932), as it does again after a reload
      // that kept no view of its own; the walk resumes the drawing from there.
      await resumeIfLanded(page)
      await page.locator('.react-flow__node').nth(6).waitFor()
      if (width === 375) await page.locator('#review-trigger').click()
      await page.reload()
      await resumeIfLanded(page)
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
      // At 375px the example fits below 55% zoom, where advisory badges hide and node aria-labels keep the counts.
      const lowZoom = await page.locator('.canvas[data-zoom-detail="low"]').count() > 0
      if (lowZoom) {
        assert.match(await page.locator(second).getAttribute('aria-label'), /open questions?/)
        assert.equal(await page.locator('.block__badge:not(.is-blocking):visible').count(), 0)
      } else {
        await reach('.block__badge')
      }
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
  for (const [colorScheme, width] of [['light', 1440], ['dark', 1440], ['dark', 375]]) {
    const hasTouch = width === 375
    const tab = browser.browserType().name() === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab'
    const page = await browser.newPage({ viewport: { width, height: 812 }, colorScheme, reducedMotion: 'reduce', hasTouch })
    page.setDefaultTimeout(5000)
    const activate = locator => hasTouch ? locator.tap() : locator.click()
    const nodes = page.locator('.react-flow__node')
    const edges = page.locator('.react-flow__edge')
    const dimmed = page.locator('.react-flow :is(.react-flow__node, .react-flow__edge).is-dimmed')
    const opacity = locator => locator.evaluate(element => Number(getComputedStyle(element).opacity))
    try {
      await page.goto(url)
      await openExampleReview(page, activate)
      await page.locator(`html[data-theme="${colorScheme}"]`).waitFor()
      await nodes.nth(6).waitFor()
      assert.equal(await dimmed.count(), 0)

      const email = cardOf(page, 'What happens when the downstream hangs?', 'Notification service → Email provider')
      if (!hasTouch && colorScheme === 'dark') {
        await page.getByRole('tab', { name: 'Flows' }).click()
        await page.getByRole('button', { name: /^Place an order/ }).click()
        await page.getByText('The load balancer hands the request to the Orders API.', { exact: true }).click()
        await page.locator('.react-flow__edge[data-id="e6"].is-dimmed').waitFor()
        await page.locator('#tab-review').click()
      }
      await activate(email.locator('.finding__main'))
      if (hasTouch) await page.locator('#inspector-panel').waitFor({ state: 'hidden' })
      await page.waitForFunction(() => {
        const edge = document.querySelector('.react-flow__edge[data-id="e6"].selected')
        return edge && getComputedStyle(edge).opacity === '1'
      })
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

      const connectionPill = page.locator('.canvas-block-focus[aria-label="Connection focus"]')
      await connectionPill.waitFor()
      if (!hasTouch) {
        const actions = await page.locator('.selection-bar--edge').boundingBox()
        const focus = await connectionPill.boundingBox()
        assert.ok(focus.y + focus.height <= actions.y, 'Connection focus overlaps quick actions')
      }
      assert.match(await connectionPill.textContent(), /Focusing Connection: Notification service/)
      if (hasTouch) await activate(connectionPill.getByRole('button', { name: 'Show all', exact: true }))
      else await page.keyboard.press('Escape')
      await connectionPill.waitFor({ state: 'detached' })
      if (!hasTouch) assert(await email.locator('.finding__main').isVisible(), 'Escape clears the connection highlight and leaves Review open')
      await page.waitForFunction(() => document.querySelector('.react-flow__edge[data-id="e6"].selected') === null && document.querySelector('.react-flow .is-dimmed') === null)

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

      const pill = page.locator('.canvas-block-focus').filter({ hasText: 'Focusing Orders API' })
      await pill.waitFor()

      if (!hasTouch) await checkDimmedTabStops(page, tab, colorScheme)
      if (hasTouch) await activate(pill.getByRole('button', { name: 'Show all', exact: true }))
      else await page.keyboard.press('Escape')
      await focusedNode.waitFor({ state: 'detached' })
      if (!hasTouch) assert(await block.isVisible(), 'Escape clears the block highlight and leaves Review open')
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

/** Walk past dimmed canvas controls in both directions without changing the selection. */
async function checkDimmedTabStops(page, tab, theme) {
  for (const key of ['Shift+' + tab, tab]) {
    const seen = new Set()
    for (let count = 0; count < 100 && seen.size < 4; count++) {
      await page.keyboard.press(key)
      const stop = await page.evaluate(() => {
        const focus = document.activeElement
        const item = focus?.closest('.react-flow__node.is-dimmed, .react-flow__edge.is-dimmed')
        if (!item) return null
        const kind = item.matches('.react-flow__node') ? 'block' : 'edge'
        const { opacity, transitionProperty } = getComputedStyle(item)
        if (focus === item) return { kind, opacity, transitionProperty }
        if (focus.matches('.block__badge, .link__badge')) return { kind: kind + ' badge', opacity, transitionProperty }
        return null
      })
      if (!stop) continue
      assert.equal(stop.transitionProperty, 'none', `${theme} ${key}: focused ${stop.kind} can transition opacity`)
      assert.equal(stop.opacity, '1', `${theme} ${key}: focused ${stop.kind} is still dimmed`)
      seen.add(stop.kind)
    }
    assert.equal(seen.size, 4, `${theme} ${key}: only reached ${[...seen].join(', ')}`)
    if (key !== tab) await page.keyboard.press(key)
  }
}

async function checkLayerJump(browser, url) {
  const modes = browser.browserType().name() === 'chromium' ? ['projector', 'forced colors'] : ['projector']
  for (const mode of modes) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 812 }, reducedMotion: 'reduce' })
    page.setDefaultTimeout(5000)
    try {
      if (mode === 'forced colors') await page.emulateMedia({ forcedColors: 'active' })
      await page.goto(url)
      await (await libraryExample(page)).click()
      if (mode === 'projector') {
        await page.getByRole('button', { name: 'More', exact: true }).click()
        await page.getByRole('button', { name: 'Theme', exact: true }).click()
        await page.getByRole('radio', { name: /^Projector/ }).click()
        await page.locator('html[data-theme="projector"]').waitFor()
        await page.keyboard.press('Escape')
      }
      await page.getByRole('tab', { name: 'Diagram settings', exact: true }).click()
      await page.getByRole('button', { name: 'Layers', exact: true }).click()
      await page.getByRole('button', { name: 'Add a layer', exact: true }).click()
      await page.getByRole('button', { name: 'Highlight this layer: everything else is dimmed' }).click()
      const target = page.locator('.react-flow__edge[data-id="e6"]')
      await page.locator('.react-flow__edge[data-id="e6"].is-dimmed').waitFor()
      await page.locator('#tab-review').click()
      await cardOf(page, 'What happens when the downstream hangs?', 'Notification service → Email provider').locator('.finding__main').click()
      await page.waitForFunction(() => {
        const edge = document.querySelector('.react-flow__edge[data-id="e6"].selected')
        return edge && getComputedStyle(edge).opacity === '1'
      })
      assert.equal(await target.evaluate(edge => edge.classList.contains('is-dimmed')), false)
      await page.locator('.react-flow :is(.react-flow__node, .react-flow__edge).is-dimmed').first().waitFor({ state: 'detached' })
      console.info(`Review canvas target stays at full opacity after highlighting a layer in ${mode}`)
    } finally {
      await page.close()
    }
  }
}
