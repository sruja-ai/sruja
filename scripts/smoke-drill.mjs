import assert from 'node:assert/strict'
import { mapSaved } from './perf-seed.mjs'

function scenario(count) {
  const saved = mapSaved()
  const [root, child] = saved.diagrams
  saved.prefs.paletteOpen = false
  saved.diagrams = [root, child]
  saved.systems = { [root.systemId]: saved.systems[root.systemId] }
  const model = root.model
  model.nodes = model.nodes.slice(0, 2)
  delete model.nodes[1].opens
  model.layout = Object.fromEntries(model.nodes.map(node => [node.id, model.layout[node.id]]))
  if (count === 2) model.layout[model.nodes[1].id] = { ...model.layout[model.nodes[0].id], x: 280 }
  const steps = model.nodes.slice(0, count).map(node => ({ id: node.id, type: 'process', nodes: [node.id], caption: node.name }))
  model.flows = [{ id: 'flow', name: 'Payment', steps }]
  return saved
}

export async function checkDrill(browser, url) {
  for (const [width, height, count] of [[1024, 664, 2], [375, 812, 1]]) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: width === 375, reducedMotion: 'reduce' })
    page.setDefaultTimeout(5000)
    try {
      const saved = scenario(count)
      await page.addInitScript(data => {
        if (!localStorage.getItem('sruja')) localStorage.setItem('sruja', JSON.stringify(data))
        localStorage.setItem('sruja:tips', 'put away')
      }, saved)
      await page.goto(url)
      const [parent, leaf] = saved.diagrams[0].model.nodes
      const block = page.locator(`.react-flow__node[data-id="${parent.id}"]`)
      const marker = block.locator('.opens-marker')
      const checkStep = async () => {
        assert.equal(await page.locator('.present__tick[aria-current="step"]').getAttribute('aria-label'), 'Step 1')
        assert.equal(await page.locator('.present__text').innerText(), parent.name)
      }
      await page.locator('.canvas-play').waitFor()
      await page.reload()
      await page.locator('.canvas-play').click()
      for (const method of width === 375 ? ['touch'] : ['double-click', 'keyboard']) {
        if (method === 'touch') await marker.tap()
        if (method === 'double-click') await block.dblclick()
        if (method === 'keyboard') {
          await block.focus()
          await page.keyboard.press(browser.browserType().name() === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab')
          assert(await marker.evaluate(button => button === document.activeElement))
          await page.keyboard.press('Enter')
        }
        const back = page.getByRole('button', { name: /Back to “Payments platform”/ })
        await back.waitFor()
        await checkStep()
        await back.click()
        await block.waitFor()
        await checkStep()
      }
      // Restore the rest of the architecture before advancing from an unrelated block.
      const leafBlock = page.locator(`.react-flow__node[data-id="${leaf.id}"]`)
      assert.equal(await leafBlock.count(), 0)
      await page.getByRole('button', { name: 'Show the whole architecture' }).click()
      await checkStep()
      await leafBlock.click({ position: { x: 24, y: 12 } })
      assert.equal(await page.locator('.present__tick[aria-current="step"]').getAttribute('aria-label'), count === 1 ? 'The end' : 'Step 2')
    } finally {
      await page.close()
    }
  }
}
