import { readdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const vite = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false } })
let browser
try {
  await vite.listen()
  browser = await chromium.launch()
  async function example(width, id, height = width === 390 ? 844 : 900, hasTouch = width < 720) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch, reducedMotion: 'reduce' })
    page.setDefaultTimeout(6000)
    await page.goto(vite.resolvedUrls.local[0] + '?example=' + id)
    return page
  }
  const zoom = page => page.locator('.react-flow__viewport').evaluate(el => new DOMMatrix(getComputedStyle(el).transform).a)
  for (const [width, height] of [[320, 690], [390, 844], [568, 320], [667, 331], [667, 375]]) {
    const page = await example(width, 'payments-platform&d=pay-top', height)
    const pill = page.locator('.canvas-fitall')
    await pill.waitFor()
    const fit = await pill.boundingBox()
    const controls = await page.locator('.react-flow__controls').boundingBox()
    assert.ok(fit.x >= controls.x + controls.width || fit.y + fit.height <= controls.y, `Fit all overlaps zoom controls at ${width}×${height}`)
    const play = await page.locator('.canvas-play').boundingBox()
    assert.ok(fit.x + fit.width <= play.x || fit.y >= play.y + play.height, `Fit all overlaps Play at ${width}×${height}`)
    assert.ok(fit.x >= 0 && fit.x + fit.width <= width, 'Fit all stays on screen')
    await page.locator('.canvas-fitall__away').tap()
    await pill.waitFor({ state: 'hidden' })
    await page.close()
  }
  // The Review panel floats over the canvas at these widths. Test both actions with it open.
  for (const [width, height, action, touch] of [
    [600, 320, 'Dismiss Fit all', true],
    [667, 331, 'Fit all', true],
    [844, 390, 'Dismiss Fit all', true],
    [667, 375, 'Dismiss Fit all', false],
    [600, 720, 'Fit all', true],
  ]) {
    const page = await example(width, 'payments-platform&d=pay-top', height, touch)
    const pill = page.locator('.canvas-fitall')
    await pill.waitFor()
    const activate = button => touch ? button.tap() : button.click()
    await activate(page.getByRole('button', { name: 'Review panel', exact: true }))
    const panel = page.locator('.inspector')
    await panel.waitFor()
    if (width === 600 && height === 320) {
      // Wider system fonts wrap the status line and leave only 103px for both rows.
      const canvas = await page.locator('.canvas').boundingBox()
      if (canvas.height > 103) await page.setViewportSize({ width, height: Math.round(height - canvas.height + 103) })
      assert.ok((await page.locator('.canvas').boundingBox()).height < 104, 'exercise the short canvas even with narrow fonts')
      const controls = page.locator('.react-flow__controls')
      const zoomTop = (await controls.boundingBox()).y
      for (const control of [page.locator('.canvas-play'), pill]) {
        const box = await control.boundingBox()
        assert.ok(box.y + box.height <= zoomTop, 'Play and Fit all must stay above zoom on a short canvas')
      }
      assert.ok(await controls.getByRole('button').evaluateAll(buttons => buttons.every(button => button.getBoundingClientRect().height >= 44)),
        'zoom buttons keep their touch height')
      await page.setViewportSize({ width, height })
    }
    const fit = await pill.boundingBox()
    const canvas = await page.locator('.canvas').boundingBox()
    assert.ok(fit.y >= canvas.y && fit.x >= canvas.x && fit.x + fit.width <= (await panel.boundingBox()).x,
      `Fit all must stay on the exposed canvas at ${width}×${height}`)
    for (const selector of ['.canvas-add', '.canvas-play', '.react-flow__controls']) {
      const box = await page.locator(selector).boundingBox()
      assert.ok(box.x + box.width <= fit.x || fit.x + fit.width <= box.x || fit.y + fit.height <= box.y || box.y + box.height <= fit.y,
        `Fit all overlaps ${selector} at ${width}×${height}`)
    }
    const recording = height === 320 || width === 844
    if (recording) {
      await panel.getByText('Flows', { exact: true }).tap()
      await page.getByRole('button', { name: 'Record a new scenario' }).tap()
      const banner = page.locator('.canvas-banner')
      await banner.waitFor()
      const stop = banner.getByRole('button', { name: 'Stop recording' })
      await stop.tap({ trial: true })
      const box = await banner.boundingBox()
      const recordingFit = await pill.boundingBox()
      assert.ok(box.y >= recordingFit.y + recordingFit.height && box.y + box.height <= height, 'recording clears Fit all and stays on screen')
      assert.ok(recordingFit.y + recordingFit.height <= (await page.locator('.react-flow__controls').boundingBox()).y,
        'recording leaves room for zoom below Fit all')
    }
    const before = await zoom(page)
    await activate(pill.getByRole('button', { name: action, exact: true }))
    await pill.waitFor({ state: 'hidden' })
    if (action === 'Fit all') {
      await page.waitForFunction(scale => new DOMMatrix(getComputedStyle(document.querySelector('.react-flow__viewport')).transform).a < scale, before)
    } else assert.equal(await zoom(page), before, 'dismiss keeps the current zoom')
    assert.ok(await panel.isVisible(), 'the action leaves Review open')
    if (recording) {
      await page.locator('.canvas-banner').getByRole('button', { name: 'Stop recording' }).tap()
      await page.locator('.canvas-banner').waitFor({ state: 'hidden' })
      assert.ok(await panel.isVisible(), 'stopping recording leaves Review open')
    }
    await page.close()
  }
  {
    // This map fits at both heights, so only the sheet's CSS height limit changes.
    const page = await example(1440, 'bank-nightly-batch')
    await page.locator('#topbar-overview').click()
    await page.getByRole('button', { name: 'Show every participant' }).click()
    await page.getByRole('button', { name: 'Actual size of the context' }).click()
    const map = page.locator('.overview-map__svg')
    const widthAfterLayout = () => map.evaluate(async svg => {
      // Let the resize observer and the resulting React update settle before measuring.
      for (let frame = 0; frame < 4; frame++) await new Promise(resolve => requestAnimationFrame(resolve))
      return svg.getBoundingClientRect().width
    })
    const actual = await widthAfterLayout()
    await page.setViewportSize({ width: 1440, height: 800 })
    assert.equal(await widthAfterLayout(), actual)
    await page.getByRole('button', { name: 'Zoom into the context' }).click()
    assert.ok(await widthAfterLayout() > actual, 'the first zoom holds after a height-only resize')
    await page.close()
  }
  for (const [width, id] of [[390, 'payments-platform&d=pay-top'], [390, 'payments-platform&d=pay-top&b=platform'], [1440, 'hospital-appointments']]) {
    const page = await example(width, id)
    if (id.includes('&b=')) {
      await page.locator('.react-flow__node.selected').first().waitFor()
      await page.waitForFunction(() => new DOMMatrix(getComputedStyle(document.querySelector('.react-flow__viewport')).transform).a >= 0.6)
    } else {
      await page.locator('.canvas-fitall__fit').waitFor()
      await page.waitForFunction(() => new DOMMatrix(getComputedStyle(document.querySelector('.react-flow__viewport')).transform).a === 0.6)
      await page.locator('.canvas-fitall__fit').click()
      await page.waitForFunction(() => new DOMMatrix(getComputedStyle(document.querySelector('.react-flow__viewport')).transform).a < 0.4)
    }
    console.log(width, id, 'zoom', await zoom(page))
    await page.close()
  }
  const featured = ['payments-platform', 'payments-api', 'messaging', 'hospital-appointments', 'video-meeting']
  for (const width of [1440, 390]) {
    const examples = width === 390 ? featured : readdirSync('examples').filter(name => name.endsWith('.json')).map(name => name.slice(0, -5))
    for (const id of examples) {
      const page = await example(width, id)
      if (width === 1440) await page.locator('#topbar-overview').click()
      const cards = page.locator('.context-cards')
      await cards.waitFor()
      if (width === 390) {
        const resume = await page.locator('.ovpage__switch').boundingBox()
        assert.ok(resume.height >= 44, id + ' Resume diagram has a full touch target')
      }
      assert.equal(await cards.locator('h4').count(), 3)
      assert.equal(await page.locator('.overview-map').count(), 0)
      assert.equal(await page.locator('.ovpage__scroll').evaluate(el => el.scrollWidth <= el.clientWidth), true)
      assert.ok(await cards.locator('strong').evaluateAll(nodes => nodes.every(node => node.scrollWidth <= node.clientWidth)))
      const columns = await cards.locator('h4').evaluateAll(nodes => new Set(nodes.map(node => node.getBoundingClientRect().left)).size)
      assert.equal(columns, width === 390 ? 1 : 3)
      if (process.env.CARD_SCREENSHOTS && featured.includes(id)) await page.screenshot({ path: process.env.CARD_SCREENSHOTS + '/' + id + '-' + width + '.png' })
      if (id === 'payments-api' && width === 1440) {
        await cards.locator('path').first().waitFor({ state: 'attached' })
        assert.ok(await cards.locator('path').count() >= 2)
      }
      const first = cards.locator('.context-cards__card').first()
      if (width === 390) await first.tap()
      else await first.press('Enter')
      const details = page.locator('.context-cards__details')
      await details.waitFor()
      if (width === 390) await page.getByRole('dialog').waitFor()
      await page.keyboard.press('Escape')
      await details.waitFor({ state: 'hidden' })
      await cards.waitFor()
      console.log(width, id, 'inspected', await cards.locator('.context-cards__card').count())
      if (featured.includes(id)) {
        if (width === 390) await first.tap()
        else await first.press('Enter')
        const open = details.getByRole('button', { name: 'Open in diagram' })
        if (width === 390) await open.tap()
        else await open.press('Enter')
        await page.locator('.ovpage').waitFor({ state: 'hidden' })
        await page.locator('.react-flow__node.selected').first().waitFor()
      }
      await page.close()
    }
  }
  for (const width of [1440, 390]) {
    for (const id of featured) {
      const page = await example(width, id)
      if (width === 1440) await page.locator('#topbar-overview').click()
      const activate = el => width === 390 ? el.tap() : el.click()
      await activate(page.getByRole('button', { name: 'Show every participant' }))
      const box = page.locator('.overview-map__group').first()
      await box.waitFor()
      await activate(page.getByRole('button', { name: 'Fit the context to its sheet' }))
      const fits = await page.locator('.overview-map__scroll').evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1)
      assert.ok(fits, id + ' context fit at ' + width)
      if (id === 'messaging') {
        for (const count of [7, 2]) {
          const bundle = page.locator('.overview-map__hit[aria-label$="' + count + ' joins"]')
          await bundle.press('Enter')
          const choices = page.locator('.overview-map__join-word')
          assert.equal(await choices.count(), count)
          await choices.last().press('Enter')
          assert.equal(await choices.last().getAttribute('aria-pressed'), 'true')
          await page.keyboard.press('Escape')
        }
      }
      await activate(box)
      if (width === 1440) {
        const other = page.locator('.overview-map__group').nth(1)
        await page.mouse.move(0, 0)
        await other.dispatchEvent('pointerover', { pointerType: 'touch' })
        assert.equal(await box.getAttribute('aria-pressed'), 'true', 'touch entry keeps the selection')
        await other.hover()
        assert.equal(await other.getAttribute('aria-pressed'), 'true', 'mouse entry previews the other box')
        await page.mouse.move(0, 0)
      }
      assert.equal(await box.getAttribute('aria-pressed'), 'true')
      await activate(page.locator('.overview-map__open'))
      await page.locator('.ovpage').waitFor({ state: 'hidden' })
      await page.locator('.react-flow__node').first().waitFor()
      console.log(width, id, 'fit, select and open')
      await page.close()
    }
  }
} finally {
  await browser?.close()
  await vite.close()
}
