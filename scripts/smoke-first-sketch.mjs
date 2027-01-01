// A scripted rehearsal of #1148. The browser can expose a consequence, but only a participant can explain it.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { point } from './smoke-drawing-gestures.mjs'

const vite = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false } })
let browser
try {
  console.log('Scripted Chromium rehearsal. Timings exclude human discovery and explanation.')
  await vite.listen()
  browser = await chromium.launch()
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const phone = width === 390
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: phone, reducedMotion: 'reduce' })
    page.setDefaultTimeout(6000)
    const act = locator => phone ? locator.tap() : locator.click()
    const button = name => page.getByRole('button', { name, exact: true })
    const nodes = page.locator('.react-flow__node')
    const edges = page.locator('.react-flow__edge')
    const session = phone && await page.context().newCDPSession(page)
    const start = performance.now()
    const mark = step => console.log(width, Math.round(performance.now() - start), 'ms', step)
    await page.goto(vite.resolvedUrls.local[0])
    await page.locator('.canvas-empty').waitFor()
    assert.equal(await nodes.count(), 0)
    mark('Blank editor')
    if (phone) {
      await act(button('More'))
      await act(button('Edit diagram'))
      mark('Phone starts view-only. Entered editing through More.')
    }
    const blocks = [['Checkout', 'Service'], ['Orders', 'Service'], ['Ledger', 'Database']]
    for (const [i, [name, kind]] of blocks.entries()) {
      await act(page.locator('#canvas-add-button'))
      await act(page.locator('#quick-add-types'))
      await page.locator('#quick-add-search').fill(kind)
      await act(page.locator('#quick-add-list li').first().filter({ hasText: kind }))
      await page.locator('#quick-add-name').fill(name)
      await act(page.locator('.quick-add__controls .button--primary'))
      await nodes.nth(i).filter({ hasText: name }).waitFor()
      mark('Added ' + name)
      if (phone && await page.locator('#inspector-panel').isVisible()) await act(button('Review panel'))
    }
    for (const i of [0, 1]) {
      if (session) {
        // Real touch input from the visible connection handle to the next block.
        const touch = (type, touchPoints) => session.send('Input.dispatchTouchEvent', { type, touchPoints })
        const [x, y] = await point(nodes.nth(i).locator('.block__connect--right'))
        const [tx, ty] = await point(nodes.nth(i + 1))
        await touch('touchStart', [{ x, y }])
        for (let j = 1; j <= 10; j++) await touch('touchMove', [{ x: x + (tx - x) * j / 10, y: y + (ty - y) * j / 10 }])
        await touch('touchEnd', [])
      } else {
        await page.keyboard.press('Escape')
        await page.keyboard.press('Shift+L')
        for (let j = 0; j <= i; j++) await page.keyboard.press('ArrowRight')
        await page.keyboard.press('Enter')
        await page.keyboard.press('ArrowRight')
        await page.keyboard.press('Enter')
        await page.keyboard.press('Escape')
      }
      await edges.nth(i).waitFor({ state: 'attached' })
      const label = await edges.nth(i).getAttribute('aria-label')
      assert.ok(label.startsWith('Connection: ' + blocks[i][0] + ' calls ' + blocks[i + 1][0] + ' and waits'))
      mark(label)
    }
    await act(page.locator('#review-trigger'))
    const finding = page.locator('.finding').first()
    const read = async (selector, expected) => {
      const item = finding.locator(selector)
      await item.waitFor()
      await item.scrollIntoViewIfNeeded()
      const text = await item.innerText()
      assert.match(text, expected)
      mark(text)
    }
    await read('.finding__target', /^Orders$/)
    await read('.finding__question', /instance dies/)
    await act(finding.locator('.finding__why-toggle'))
    await read('.finding__kind-detail', /advisory/)
    await read('.finding__why', /caller sees errors/)
    await read('.finding__input', /Instances: 1 .*default.*not set/)
    await read('.finding__suggestion', /at least two instances/)
    await act(finding.locator('.finding__main'))
    await page.locator('.react-flow__node.selected').filter({ hasText: 'Orders' }).waitFor()
    mark('Finding selected Orders on the canvas')
    await page.close()
  }
} finally {
  await browser?.close()
  await vite.close()
}
