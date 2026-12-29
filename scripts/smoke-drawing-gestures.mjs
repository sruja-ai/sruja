import assert from 'node:assert/strict'
import { overlaps } from './smoke-drawing-cases.mjs'

export async function point(locator, x = 0.5, y = 0.5) {
  await locator.waitFor()
  const box = await locator.boundingBox()
  return [box.x + x * box.width, box.y + y * box.height]
}

export async function phone(page, log, step, shot) {
  const button = (name) => page.getByRole('button', { name, exact: true })
  if (log.engine !== 'chromium') {
    log.links = []
    log.skipped = ['Native touch drag and pinch require Chromium CDP']
  }
  const nodes = page.locator('.react-flow__node')
  const add = page.locator('#canvas-add-button')
  await step('Enter phone editing', async () => {
    if (!(await add.isVisible())) {
      await button('More').tap()
      await button('Edit diagram').tap()
    }
    await add.waitFor()
  })
  for (const [i, kind] of log.blocks.entries())
    await step('Tap to add ' + kind, async () => {
      await add.tap()
      await page.locator('#quick-add-types').tap()
      await page.locator('#quick-add-search').fill(kind)
      await page.locator('#quick-add-list li').first().tap()
      await page.locator('#quick-add-name').fill(['Orders', 'Ledger'][i])
      await page.locator('.quick-add__controls .button--primary').tap()
      await nodes.nth(i).waitFor()
      if (await page.locator('#inspector-panel').isVisible()) await button('Review panel').tap()
    })
  if (log.engine === 'chromium') {
    const session = await page.context().newCDPSession(page)
    const touch = (type, ...points) =>
      session.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], i) => ({ id: i, x, y })) })
    await step('Connect by touch', async () => {
      const [x, y] = await point(nodes.first().locator('.block__connect--right'))
      const [tx, ty] = await point(nodes.nth(1))
      await touch('touchStart', [x, y])
      for (let i = 1; i <= 10; i++) await touch('touchMove', [x + ((tx - x) * i) / 10, y + ((ty - y) * i) / 10])
      await touch('touchEnd')
      await page.locator('.react-flow__edge').waitFor({ state: 'attached' })
    })
    await step('Pinch to zoom', async () => {
      const view = page.locator('.react-flow__viewport')
      const before = await view.getAttribute('style')
      await touch('touchStart', [155, 600], [235, 600])
      for (let i = 1; i <= 8; i++) await touch('touchMove', [155 - 8 * i, 600], [235 + 8 * i, 600])
      await touch('touchEnd')
      await page.waitForFunction(
        (old) => document.querySelector('.react-flow__viewport').getAttribute('style') !== old,
        before,
      )
    })
  }
  await shot('phone')
  await step('Open phone review', async () => {
    await page.getByRole('button', { name: /^See [0-9]+ questions?/ }).tap()
    await page.locator('.finding').first().waitFor()
    await shot('review')
  })
  await step('Reload on phone', async () => {
    await page.reload()
    await nodes.nth(1).waitFor()
    if (log.engine === 'chromium') await page.locator('.react-flow__edge').waitFor({ state: 'attached' })
  })
}

// Place a spaced triangle without compensating for any automatic changes to the view.
export async function placement(page, log, step, shot) {
  const nodes = page.locator('.react-flow__node')
  const targets = [
    [590, 230],
    [975, 230],
    [760, 520],
  ]
  const skip = page.getByRole('button', { name: 'Not now', exact: true })
  if (await skip.isVisible()) await skip.click()
  for (const [i, kind] of log.blocks.entries())
    await step('Drop ' + kind + ' at ' + targets[i], async () => {
      await page.locator('#canvas-add-button').click()
      await page.locator('#quick-add-types').click()
      const item = page.getByRole('option', { name: new RegExp('^' + kind + ' ') }).first()
      const [x, y] = targets[i]
      const pane = page.locator('.react-flow__pane')
      const box = await pane.boundingBox()
      const targetPosition = { x: x - box.x, y: y - box.y }
      const from = await point(item)
      await item.dragTo(pane, { targetPosition })
      await page.locator('#quick-add-name').fill(['Checkout', 'Orders', 'Ledger'][i])
      await page.locator('#quick-add-name').press('Enter')
      await nodes.nth(i).waitFor()
      await nodes.nth(i).hover({ trial: true })
      const center = await point(nodes.nth(i))
      log.drags.push({ from, to: [x, y], center, distancePx: Math.round(Math.hypot(center[0] - x, center[1] - y)) })
      await shot('drop-' + (i + 1))
    })
  // Node transforms use diagram coordinates. The viewport can pan or zoom on reload.
  const layout = () => nodes.evaluateAll((elements) =>
    elements.map((node) => {
      const { e: x, f: y } = new DOMMatrixReadOnly(getComputedStyle(node).transform)
      return { name: node.dataset.id, x, y, width: node.offsetWidth, height: node.offsetHeight }
    }).sort((a, b) => a.name.localeCompare(b.name)),
  )
  const boxes = await layout()
  await step('Check release positions and unintended overlap', async () => {
    assert.equal(boxes.length, targets.length)
    log.overlap = overlaps(boxes)
    assert.deepEqual(log.overlap, [], 'Separate drops produced overlapping blocks')
    assert(
      log.drags.every((d) => d.distancePx <= 15),
      'Block moved away from the release point',
    )
  })
  await step('Reload and recheck the placed blocks', async () => {
    await page.reload()
    await nodes.nth(targets.length - 1).waitFor()
    const restored = await layout()
    const positions = (blocks) => blocks.map(({ name, x, y }) => ({ name, x, y }))
    assert.deepEqual(positions(restored), positions(boxes), 'Reload changed the saved block positions')
    log.reload = { overlap: overlaps(restored) }
    assert.deepEqual(log.reload.overlap, [], 'Reloaded blocks overlap')
    await shot('reloaded')
  })
}
