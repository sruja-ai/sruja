import assert from 'node:assert/strict'
import { mapSaved, perfSaved } from './perf-seed.mjs'

export async function checkFit(browser, url) {
  for (const [width, height, span] of [[320, 625, 1900], [400, 681, 1900], [681, 320, 1900], [1440, 900, 1900], [320, 681, 280]]) {
    const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce', hasTouch: width < 800 })
    page.setDefaultTimeout(4000)
    try {
      const saved = mapSaved()
      saved.prefs = { panelOpen: false, paletteOpen: false }
      const model = perfSaved().diagrams[0].model
      model.nodes = model.nodes.slice(1, 5)
      model.edges = [model.edges[1]]
      model.layout = Object.fromEntries(model.nodes.map(({ id }, i) => [
        id, { x: (i % 2) * span, y: i < 2 ? 0 : 250, w: 210, h: 80 },
      ]))
      saved.diagrams[0].model = model
      saved.diagrams = [saved.diagrams[0]]
      saved.systems = { [saved.diagrams[0].systemId]: saved.systems[saved.diagrams[0].systemId] }
      saved.diagrams[0].viewport = { x: 20, y: 20, zoom: 1 }
      await page.addInitScript(data => {
        if (!localStorage.getItem('sruja')) localStorage.setItem('sruja', JSON.stringify(data))
        localStorage.setItem('sruja:tips', 'put away')
      }, saved)
      await page.goto(url)
      await page.locator('.react-flow__node').nth(3).waitFor()
      // The key to the diagram is asked for from the line under the canvas, before the fit: the fit is then
      // made with it showing, and leaves room for it as for everything at the foot of the canvas.
      if (width === 681) {
        await page.locator('#legend-trigger').click()
        await page.locator('.legend').waitFor()
      }
      const fit = page.locator('.react-flow__controls-fitview')
      if (!await fit.isVisible()) await page.getByRole('button', { name: 'Edit diagram' }).click()
      // A press anywhere outside the key puts it away, a press on the Fit button among them; the fit is asked
      // for with the keys instead, which leave the key standing while the view is made to fit it.
      if (width === 681) {
        await fit.focus()
        await page.keyboard.press('Enter')
      } else {
        await fit.click()
      }
      const checkBounds = () => page.waitForFunction(() => {
        const canvas = document.querySelector('.react-flow').getBoundingClientRect()
        const controls = document.querySelector('.react-flow__controls').getBoundingClientRect()
        const nodes = [...document.querySelectorAll('.react-flow__node')]
        return controls.top >= canvas.top && nodes.length === 4 && nodes.every(node => {
          const r = node.getBoundingClientRect()
          return r.width > 0 && r.left >= canvas.left && r.top >= canvas.top &&
            r.right <= canvas.right && r.bottom <= canvas.bottom &&
            (r.bottom <= controls.top || r.left >= controls.right)
        })
      })
      await checkBounds()
      if (width === 681) {
        const legend = await page.locator('.legend').boundingBox()
        const controls = await page.locator('.react-flow__controls').boundingBox()
        assert(legend && controls && legend.x >= controls.x + controls.width && legend.x + legend.width <= width)
      }
      if (width === 320 && span === 1900) {
        await page.waitForFunction(() => JSON.parse(localStorage.getItem('sruja')).diagrams[0].viewport?.zoom < 0.2)
        await page.reload()
        await fit.waitFor()
        await checkBounds()
      }
      const block = page.locator('.react-flow__node').first()
      const before = await block.boundingBox()
      await page.locator('.react-flow__controls-zoomin').click()
      await page.waitForFunction(w => document.querySelector('.react-flow__node').getBoundingClientRect().width > w, before.width)
      await fit.focus()
      await page.keyboard.press('Enter')
      await checkBounds()
      assert(await fit.isEnabled())
    } finally {
      await page.close()
    }
  }
}
