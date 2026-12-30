import assert from 'node:assert/strict'
import { mapSaved, perfSaved } from './perf-seed.mjs'
import { checkTouchConnect } from './smoke-touch-connect.mjs'

export async function checkConnections(browser, url) {
  for (const zoom of [0.5, 0.65, 1, 1.5]) {
    const lowZoom = zoom < 0.55
    const page = await browser.newPage({ viewport: { width: 1680, height: 950 }, reducedMotion: 'reduce' })
    page.setDefaultTimeout(3000)
    const saved = mapSaved()
    saved.prefs = { panelOpen: false, paletteOpen: false }
    const parent = saved.diagrams[0]
    parent.viewport = { x: 180, y: 160, zoom }
    const model = perfSaved().diagrams[0].model
    parent.model = model
    model.nodes = model.nodes.slice(1, 5)
    // At low zoom, unconfirmed evidence alone must not promote an advisory badge.
    if (lowZoom) model.nodes[1] = { ...model.nodes[1], evidence: { timeoutMs: { origin: 'inferred', tool: 'outline import' } } }
    model.edges = [model.edges[1]]
    if (lowZoom) {
      // A real timeout overrun still has a pressable badge below 55%.
      model.edges[0].props.timeoutMs = 100
      model.edges.push({ id: 'slow', from: 'p2', to: 'p3', props: { call: 'sync', timeoutMs: 200 } })
    }
    model.layout = {
      p1: { x: 40, y: 40, w: 210, h: 80 },
      p2: { x: 510, y: 40, w: 210, h: 80 },
      // Keep part of the diagram outside the viewport so opening Review won't auto-fit it.
      p4: { x: 4000, y: 40, w: 210, h: 80 },
      p3: { x: 510, y: 250, w: 210, h: 80 },
    }
    saved.diagrams = [parent]
    saved.systems = { [parent.systemId]: saved.systems[parent.systemId] }
    await page.addInitScript((data) => {
      localStorage.setItem('sruja:review-marks', 'on')
      localStorage.setItem('sruja', JSON.stringify(data))
      localStorage.setItem('sruja:tips', 'put away')
    }, saved)
    await page.goto(url)
    const source = page.locator('.react-flow__node[data-id="p1"]')
    await source.waitFor()
    const handle = source.locator('.block__connect--right')
    const badge = page.locator('[data-id="e2"] .link__badge')
    if (lowZoom) {
      await badge.waitFor({ state: 'hidden' })
    } else {
      await badge.waitFor()
    }
    await page.waitForFunction(zoom => {
      const rect = document.querySelector('.block__connect--right')?.getBoundingClientRect()
      return rect !== undefined && Math.abs(rect.width - 12 * zoom) < 0.05
    }, zoom)

    // Hover alone must expose the extra hit area, before the block is selected.
    await source.hover()
    const hoverDot = await handle.boundingBox()
    await page.mouse.click(hoverDot.x + hoverDot.width / 2 + 10, hoverDot.y + hoverDot.height / 2)
    await page.locator('.quick-add').waitFor()
    await page.keyboard.press('Escape')
    await page.locator('.quick-add').waitFor({ state: 'hidden' })

    if (lowZoom) {
      // Confirmation still appears in Review, but does not create a blocking badge.
      assert.equal(await badge.isVisible(), false)
      const blocker = page.locator('.react-flow__node[data-id="p2"] .block__badge.is-blocking')
      assert.equal(await blocker.count(), 0)
      await page.locator('[data-id="slow"] .link__badge.is-blocking').click()
      await page.getByText('Has a person checked this value?', { exact: true }).first().waitFor({ state: 'attached' })
      await page.locator('.review__list').first().waitFor()
    } else {
      // Select the line beside its badge, then open the badge independently.
      const box = await badge.boundingBox()
      const line = await page.locator('.link__hit').boundingBox()
      await page.mouse.click(box.x - 8, line.y + line.height / 2)
      await page.locator('.link__halo').waitFor({ state: 'attached' })
      await badge.click()
      await page.locator('.review__list').first().waitFor()
    }

    await source.click()
    await page.locator('.react-flow__node.selected[data-id="p1"]').waitFor()
    const start = await source.boundingBox()
    await page.mouse.move(start.x + 40, start.y + start.height / 2)
    await page.mouse.down()
    await page.mouse.move(start.x + 80, start.y + start.height / 2 + 40, { steps: 10 })
    await page.mouse.up()
    await page.waitForFunction((y) => document.querySelector(`.react-flow__node[data-id="p1"]`).getBoundingClientRect().y > y, start.y + 20)

    assert.equal(await handle.evaluate(el => Number(getComputedStyle(el).getPropertyValue('--zoom'))), zoom)
    const dot = await handle.boundingBox()
    const x = dot.x + dot.width / 2 + 10
    const y = dot.y + dot.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    const target = await page.locator('.react-flow__node[data-id="p3"]').boundingBox()
    if (zoom === 1) {
      for (const cancel of ['Escape', 'blur']) {
        await page.mouse.move(target.x + 25, target.y + 25, { steps: 12 })
        await page.locator('body.is-drawing-link').waitFor()
        if (cancel === 'Escape') await page.keyboard.press('Escape')
        else await page.evaluate(() => window.dispatchEvent(new Event('blur')))
        await page.locator('body.is-drawing-link').waitFor({ state: 'detached' })
        await page.mouse.up()
        await page.locator('.react-flow__node.selected[data-id="p1"]').waitFor()
        assert.equal(await page.locator('.link__hit').count(), 1)
        assert.equal(await page.locator('#quick-add-dialog').count(), 0)
        await page.mouse.move(x, y)
        await page.mouse.down()
      }
    }
    // Release where the enlarged source handle would otherwise intercept the drop.
    await page.mouse.move(target.x + target.width - 9, target.y + target.height / 2, { steps: 15 })
    assert.equal(await page.locator('.react-flow__node[data-id="p3"] .block__connect').count(), 0)
    await page.mouse.up()
    await page.locator('.link__hit').nth(1).waitFor({ state: 'attached' })
    if (zoom === 1) await checkConnectFromSelection(page)
    await page.close()
  }
  await checkTouchConnect(browser, url)
}

/** Shift+L starts from the selected block, by the arrow keys and by a click, and Escape leaves the tool. */
async function checkConnectFromSelection(page) {
  const node = (id) => page.locator(`.react-flow__node[data-id="${id}"]`)
  const hint = page.locator('.tool-hint')
  const kept = (count) => page.waitForFunction((n) => JSON.parse(localStorage.getItem('sruja')).diagrams[0].model.edges.length === n, count)
  const last = () => page.evaluate(() => JSON.parse(localStorage.getItem('sruja')).diagrams[0].model.edges.at(-1))
  await kept(2)
  const startFrom = async (id) => {
    await page.keyboard.press('Escape')
    await node(id).click({ position: { x: 40, y: 12 } })
    await page.keyboard.press('Shift+L')
    await hint.filter({ hasText: 'Link from' }).waitFor()
  }

  await startFrom('p2')
  // Picking the selected block again, as with nothing selected, keeps it.
  await page.keyboard.press('Enter')
  assert.match(await hint.innerText(), /^Link from/)
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await kept(3)
  assert.equal((await last()).from, 'p2')
  assert.match(await hint.innerText(), /^Connect:.*Esc to finish\.$/)
  await page.keyboard.press('ControlOrMeta+z')
  await kept(2)

  await startFrom('p2')
  await node('p3').click({ position: { x: 40, y: 12 } })
  await kept(3)
  const { from, to } = await last()
  assert.deepEqual({ from, to }, { from: 'p2', to: 'p3' })
  await page.keyboard.press('Escape')
  await hint.waitFor({ state: 'detached' })
}
