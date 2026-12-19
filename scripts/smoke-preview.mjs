import assert from 'node:assert/strict'
import { mapSaved } from './perf-seed.mjs'

function previewFixture(viewport, tall) {
  const saved = mapSaved()
  saved.prefs.paletteOpen = !tall
  const [root, child] = saved.diagrams
  root.viewport = viewport
  const views = []
  for (let i = 0; i < (tall ? 15 : 1); i++) {
    const diagram = structuredClone(child)
    diagram.id = 'view-' + i
    diagram.name = 'Deployment ' + i
    diagram.model.nodes[0].name = 'Production node ' + i
    saved.diagrams.push(diagram)
    views.push({ label: 'Region ' + i, diagram: diagram.id })
  }
  root.model.nodes[0].views = views
  return saved
}

export async function checkPreview(browser, url) {
  // Lower right, upper right with a touch handle, then a scrollable phone menu.
  for (const [width, height, zoom, x, y] of [
    [1440, 900, 1, 900, 680],
    [1440, 900, 0.6, 1006, 60],
    [375, 600, 1.5, -40, 30],
  ]) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: zoom !== 1, reducedMotion: 'reduce' })
    page.setDefaultTimeout(5000)
    try {
      const tall = width === 375
      const saved = previewFixture({ x, y, zoom }, tall)
      await page.addInitScript(data => {
        localStorage.setItem('sruja', JSON.stringify(data))
        localStorage.setItem('sruja:tips', 'put away')
      }, saved)
      await page.goto(url)
      const marker = page.locator('.opens-marker').first()
      const card = page.locator('.peek-card')
      await page.waitForFunction(expected => {
        const pane = document.querySelector('.react-flow__viewport')
        if (!pane) return false
        const matrix = new DOMMatrix(getComputedStyle(pane).transform)
        return matrix.e === expected.x && matrix.f === expected.y && Math.abs(matrix.a - expected.zoom) < 0.001
      }, saved.diagrams[0].viewport)
      await marker.press('Space')
      await card.waitFor()
      const canvas = await page.locator('.canvas').boundingBox()
      const box = await card.boundingBox()
      assert(
        box.x >= canvas.x - 1 && box.y >= canvas.y - 1 &&
          box.x + box.width <= canvas.x + canvas.width + 1 && box.y + box.height <= canvas.y + canvas.height + 1,
        JSON.stringify({ canvas, box }),
      )
      await page.keyboard.press('Escape')
      await card.waitFor({ state: 'hidden' })
      assert(await marker.evaluate(el => el === document.activeElement))
      if (tall) {
        await page.keyboard.press('Space')
        assert(await card.evaluate(el => el.scrollHeight > el.clientHeight))
        await card.locator('.peek-card__go').last().click()
        await page.getByText('Production node 14', { exact: true }).first().waitFor()
      } else {
        await marker.hover()
        await card.waitFor()
        const choice = card.locator(zoom === 1 ? '.peek-card__picture' : '.peek-card__go')
        const target = await choice.boundingBox()
        await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 24 })
        await choice.click()
        const name = zoom === 1 ? saved.diagrams[1].name : 'Deployment 0'
        await page.locator('.topbar__diagram-name').filter({ hasText: name }).waitFor()
      }
    } finally {
      await page.close()
    }
  }
}
