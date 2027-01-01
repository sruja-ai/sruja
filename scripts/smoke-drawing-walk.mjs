import assert from 'node:assert/strict'
import { overlaps } from './smoke-drawing-cases.mjs'
import { phone, placement, point } from './smoke-drawing-gestures.mjs'

export async function draw(page, scenario, log, step, shot) {
  const { id, blocks, links, persona } = scenario
  const names = blocks.map((b) => b.split(':')[0])
  const rapid = persona === 'rapid'
  const keys = persona === 'keyboard'
  const button = (name) => page.getByRole('button', { name, exact: true })
  const nodes = page.locator('.react-flow__node')
  const edges = page.locator('.react-flow__edge')
  const pane = page.locator('.react-flow__pane')
  const block = (name) => page.locator(`.react-flow__node[aria-label^="${name},"]`)
  const byIndex = (i) => block(names[i])
  const press = (key) => page.keyboard.press(key)
  const add = page.locator('#canvas-add-button')
  const search = page.locator('#quick-add-search')
  const type = (text) => page.keyboard.type(text, { delay: rapid ? 0 : 28 })
  async function drag(from, to) {
    log.drags.push({ from, to })
    await page.mouse.move(...from)
    await page.mouse.down()
    try {
      await page.mouse.move(from[0] + 5, from[1])
      await page.mouse.move(...to, { steps: rapid ? 4 : 15 })
    } finally {
      await page.mouse.up()
    }
  }
  async function rename(node, name) {
    if (keys) await press('Enter')
    else await node.dblclick()
    const field = page.getByRole('textbox', { name: 'Block name', exact: true })
    await field.selectText()
    await type(name)
    await press('Enter')
    await block(name).waitFor()
  }
  async function place(spec, i) {
    const [name, kind = 'Service'] = spec.split(':')
    await step('Add and name ' + name, async () => {
      if (keys) await add.press('Enter')
      else await add.click()
      const picker = page.locator('#quick-add-types')
      if (keys) await picker.press('Enter')
      else await picker.click()
      await search.waitFor()
      await type(kind)
      const item = page.locator('#quick-add-list li').first()
      await item.filter({ hasText: kind }).waitFor()
      if (keys) await press('Enter')
      else {
        const targetPosition = { x: 475, y: 700 }
        log.drags.push({ from: await point(item), targetPosition })
        await item.dragTo(pane, { targetPosition })
      }
      await page.locator('#quick-add-name:focus').waitFor()
      await type(name)
      await press('Enter')
      await nodes.nth(i).waitFor()
      const selected = page.locator('.react-flow__node.selected')
      if (!keys) {
        const drop = log.drags.at(-1)
        const rect = await pane.boundingBox()
        drop.center = await point(selected)
        drop.distancePx = Math.round(
          Math.hypot(
            drop.center[0] - rect.x - drop.targetPosition.x,
            drop.center[1] - rect.y - drop.targetPosition.y,
          ),
        )
        if (i === 0) await shot('first-drop')
      }
      await block(name).waitFor()
    })
    if (!keys)
      await step('Position ' + name, async () => {
        const pos = await pane.boundingBox()
        const node = block(name)
        const start = await point(node)
        const target = [pos.x + 186 + (i % 3) * 355, pos.y + (i < 3 ? 170 : 480)]
        await drag(start, target)
        const end = await point(node)
        assert(Math.hypot(end[0] - target[0], end[1] - target[1]) < 42, 'Block did not follow pointer')
      })
  }
  async function inspectLayout() {
    const boxes = await Promise.all(names.map(async (name) => ({ name, ...(await block(name).boundingBox()) })))
    log.overlap = overlaps(boxes)
    assert.deepEqual(log.overlap, [], 'Overlapping blocks')
  }
  async function connect([from, to], index) {
    await step('Connect ' + names[from] + ' → ' + names[to], async () => {
      const source = byIndex(from)
      const dest = byIndex(to)
      await press('Escape')
      if (keys) {
        // The tool visits blocks in insertion order.
        await press('Shift+L')
        for (let i = 0; i <= from; i++) await press('ArrowRight')
        await press('Enter')
        for (let i = from; i !== to; i += Math.sign(to - from)) await press(to > from ? 'ArrowRight' : 'ArrowLeft')
        await press('Enter')
        await press('Escape')
      } else {
        await source.hover()
        await drag(await point(source.locator('.block__connect--right')), await point(dest))
      }
      await edges.nth(index).waitFor({ state: 'attached' })
    })
  }
  async function verify() {
    for (const name of names) await block(name).waitFor()
    assert.equal(await nodes.count(), names.length)
    await edges.nth(links.length - 1).waitFor({ state: 'attached' })
    const labels = await edges.evaluateAll((list) => list.map((e) => e.getAttribute('aria-label')))
    log.connections = labels
    assert.equal(labels.length, links.length)
    // Queue consumers are described from the receiver's perspective.
    for (const [a, b] of links) {
      assert(
        labels.some(
          (s) =>
            (s?.startsWith('Connection: ' + names[a] + ' ') && s.includes(' ' + names[b])) ||
            s?.startsWith('Connection: ' + names[b] + ' takes messages from ' + names[a] + ','),
        ),
        'Missing connection ' + names[a] + ' → ' + names[b],
      )
    }
    await inspectLayout()
  }
  await step('Verify empty canvas', async () => {
    await page.locator('.canvas-empty').waitFor()
    assert.equal(await nodes.count(), 0)
  })
  await shot('blank')
  if (persona === 'mobile') return phone(page, log, step, shot)
  if (id === 'placement') return placement(page, log, step, shot)
  if (persona === 'beginner')
    await step('Cancel mistaken search', async () => {
      await add.click()
      await page.locator('#quick-add-types').click()
      await search.waitFor()
      await type('data')
      await press('Escape')
      await search.waitFor({ state: 'hidden' })
      await page.locator('#quick-add-name').press('Escape')
    })
  for (const [i, spec] of blocks.entries()) await place(spec, i)
  await shot('blocks')
  for (const [i, link] of links.entries()) await connect(link, i)
  await step('Check layout and connections', verify)
  await shot('connected')
  await step('Undo and redo last connection', async () => {
    if (keys) await press('ControlOrMeta+z')
    else await button('Undo').click()
    await edges.nth(links.length - 1).waitFor({ state: 'detached' })
    if (keys) await press('ControlOrMeta+Shift+z')
    else await button('Redo').click()
    await verify()
  })
  if (['checkout', 'payments', 'agent'].includes(id)) await retryWorkflow(page, edges, log, step, shot)
  if (persona === 'architect') await structure(page, byIndex, place, step, shot)
  await step('Read review', async () => {
    if (!(await page.locator('#tab-review[aria-selected="true"]').isVisible())) {
      if (keys) await button('Review').press('Enter')
      else await button('Review').click()
    }
    const cards = page.locator('.finding[data-question]')
    await cards.first().waitFor()
    log.questions = await cards.allInnerTexts()
  })
  await shot('review')
  await step('Reload saved work', async () => {
    await page.reload()
    await verify()
    if (log.retry) {
      if (!(await page.locator('#tab-review').isVisible())) await button('Review panel').click()
      await page.locator('#tab-review').click()
      await page
        .getByText(/No blockers in this diagram/)
        .first()
        .waitFor()
    }
  })
  if (persona === 'returning') {
    await step('Edit after reopening', async () => {
      await rename(byIndex(0), 'Reservations')
      names[0] = 'Reservations'
      await page.reload()
      await verify()
    })
  }
  await shot('restored')
}

async function retryWorkflow(page, edges, log, step, shot) {
  const change = async (index, value) => {
    const path = edges.nth(index).locator('.link__hit')
    const pos = await path.evaluate((el) => {
      // Two calls can share a short segment near their source. Click an exposed part of this edge.
      for (const fraction of [0.3, 0.7, 0.5, 0.85, 0.15]) {
        const p = el.getPointAtLength(el.getTotalLength() * fraction).matrixTransform(el.getScreenCTM())
        if (document.elementFromPoint(p.x, p.y)?.closest('.react-flow__edge') === el.closest('.react-flow__edge')) return [p.x, p.y]
      }
      throw new Error('No exposed point on the connection')
    })
    await page.mouse.click(...pos)
    for (const [label, text] of [
      ['Timeout (ms)', index ? '250' : '2000'],
      ['Retries', value],
    ]) {
      const box = page.getByLabel(label, { exact: true })
      await box.fill(text)
      await box.press('Enter')
      assert.equal(await box.inputValue(), text)
    }
  }
  const questions = page.getByRole('button', { name: 'Review', exact: true })
  const finding = page.locator('.finding[data-question*="core-retry-amplification"]')
  await step('Set two retries on both calls', async () => {
    await change(0, '2')
    await change(1, '2')
    await questions.click()
    await finding.first().waitFor()
    await finding
      .first()
      .getByRole('button', { name: /Show Why/ })
      .click()
    log.retry = await finding.first().innerText()
    assert.match(log.retry, /9 times/)
    await shot('stacked')
  })
  await step('Remove downstream retries and recheck', async () => {
    await finding
      .first()
      .getByRole('button', { name: /Open the properties/ })
      .click()
    const field = page.getByLabel('Retries', { exact: true })
    await field.fill('0')
    await field.press('Enter')
    assert.equal(await field.inputValue(), '0')
    await page.getByRole('button', { name: 'Back to review', exact: true }).click()
    await page.locator('#tab-review[aria-selected="true"]').waitFor()
    await finding.first().waitFor({ state: 'hidden' })
    await page
      .getByText(/No blockers in this diagram/)
      .first()
      .waitFor()
  })
}

async function structure(page, byIndex, place, step, shot) {
  const first = byIndex(0)
  await step('Zoom, pan and fit', async () => {
    const viewport = page.locator('.react-flow__viewport')
    const position = () => viewport.getAttribute('style')
    const before = await position()
    await page.getByRole('button', { name: 'Zoom Out', exact: true }).click()
    await page.waitForFunction(
      (old) => document.querySelector('.react-flow__viewport').getAttribute('style') !== old,
      before,
    )
    const zoomed = await position()
    await page.mouse.move(840, 755)
    await page.keyboard.down('Space')
    await page.mouse.down()
    await page.mouse.move(884, 735, { steps: 10 })
    await page.mouse.up()
    await page.keyboard.up('Space')
    assert.notEqual(await position(), zoomed)
    await page.getByRole('button', { name: 'Fit View', exact: true }).click()
  })
  await step('Resize a block', async () => {
    await first.click()
    const before = await first.boundingBox()
    const [x, y] = await point(first.locator('.block__resize-handle.bottom.right'))
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + 16, y + 35, { steps: 10 })
    await page.mouse.up()
    assert((await first.boundingBox()).height > before.height + 10)
  })
  await step('Open a nested drawing', async () => {
    await first.click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Zoom in', exact: true }).click()
    const diagrams = page.locator('#diagrams-toggle')
    if (await diagrams.getAttribute('aria-expanded') === 'false') await diagrams.click()
    await page.getByRole('treeitem', { name: /, inside/, selected: true }).waitFor()
    await page.locator('.react-flow__node-group').waitFor()
  })
  await place('Worker', 1)
  await shot('nested')
  await step('Return and group two blocks', async () => {
    await page.locator('.topbar__crumb', { hasText: 'Untitled system overview' }).click()
    await first.click()
    await byIndex(1).click({ modifiers: ['Shift'] })
    await page.keyboard.press('ControlOrMeta+g')
    await page.locator('.react-flow__node .group').first().waitFor()
    await shot('group')
    await page.keyboard.press('ControlOrMeta+z')
    await page.locator('.react-flow__node .group').first().waitFor({ state: 'hidden' })
  })
}
