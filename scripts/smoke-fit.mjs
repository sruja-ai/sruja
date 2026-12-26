import assert from 'node:assert/strict'
import { mapSaved, perfSaved } from './perf-seed.mjs'

/** The view settles when the transform reads the same twice, a quarter second apart. */
async function settled(page) {
  const read = () => page.evaluate(() => document.querySelector('.react-flow__viewport').style.transform)
  let last = null
  for (let at = 0; at < 8; at++) {
    const zoom = await read()
    if (zoom === last) return zoom
    last = zoom
    await page.waitForTimeout(250)
  }
  return last
}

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
      const fit = page.locator('.react-flow__controls-fitview')
      if (!await fit.isVisible()) {
        await page.getByRole('button', { name: 'More', exact: true }).click()
        await page.getByRole('button', { name: 'Edit diagram', exact: true }).click()
      }
      // The key to the diagram is asked for after the bar is in its editing state, for a press anywhere outside
      // the key puts it away, a press on the bar among them. A press anywhere outside it also puts it away when
      // the Fit button is pressed, so the fit is asked for with the keys instead, which leave the key standing.
      if (width === 681) {
        await page.locator('#legend-trigger').click()
        await page.locator('.legend').waitFor()
        await fit.focus()
        await page.locator('.legend').waitFor()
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

  // A first open on a phone with nothing saved: the whole drawing is framed, not a cropped corner held at the
  // readable floor of 0.6. The Orders drawing needs less than that on a 390-wide canvas, so the floor would crop it.
  {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' })
    page.setDefaultTimeout(4000)
    try {
      await page.goto(`${url}?example=orders`, { waitUntil: 'load' })
      // The example opens as the system overview on a phone (#932); its drawing is asked for, and fitted whole, from there.
      await page.locator('.ovpage').waitFor()
      await page.getByRole('button', { name: /Resume diagram/ }).click()
      await page.locator('.ovpage').waitFor({ state: 'detached' })
      await page.locator('.react-flow__node').nth(6).waitFor()
      await page.evaluate(() => document.fonts.ready)
      await settled(page)
      const seen = await page.evaluate(() => {
        const canvas = document.querySelector('.react-flow').getBoundingClientRect()
        const nodes = [...document.querySelectorAll('.react-flow__node')].map(node => node.getBoundingClientRect())
        const zoom = Number(document.querySelector('.react-flow__viewport').style.transform.match(/scale\(([^)]+)\)/)?.[1])
        return { canvas, nodes, zoom }
      })
      const outside = seen.nodes.filter(node =>
        node.left < seen.canvas.left - 0.5 || node.top < seen.canvas.top - 0.5 ||
        node.right > seen.canvas.right + 0.5 || node.bottom > seen.canvas.bottom + 0.5,
      )
      assert.equal(outside.length, 0, `${outside.length} of ${seen.nodes.length} blocks stand outside the canvas on a phone's first open`)
      assert(seen.zoom < 0.6, `a phone's first open kept the readable floor: ${seen.zoom}`)
      console.log('390 by 844 on a phone, nothing saved: the first view framed the whole drawing.')
    } finally {
      await page.close()
    }
  }

  // The first Fit with the key open and the small map drawn, asked for with the keys as the report on the
  // issue walked it (1200 by 650 and 1200 by 900, reduced motion, no press outside the key on the way):
  // the room the fit leaves is measured from the key as it stands mounted, the key's height above the map
  // stays within what the fit can keep for it, and every block of the diagram clears the key after the fit.
  for (const [width, height] of [[1200, 650], [1200, 900], [1200, 540]]) {
    const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' })
    page.setDefaultTimeout(4000)
    try {
      const wrong = []
      page.on('pageerror', (error) => wrong.push(error.message))
      await page.goto(`${url}?example=orders`, { waitUntil: 'load' })
      await page.locator('.react-flow__node').nth(6).waitFor()
      await page.evaluate(() => document.fonts.ready)
      await settled(page)

      const fit = page.locator('.react-flow__controls-fitview')
      if (!await fit.isVisible()) {
        await page.getByRole('button', { name: 'More', exact: true }).click()
        await page.getByRole('button', { name: 'Edit diagram', exact: true }).click()
      }
      await fit.waitFor()
      await page.getByRole('button', { name: 'More', exact: true }).click()
      await page.locator('.popover').waitFor()
      await page.getByRole('button', { name: /mini-map/i }).first().click()
      await page.keyboard.press('Escape')
      await page.locator('.react-flow__minimap').waitFor()

      // Opening the key is no reason for the view to move: the zoom stays and the blocks stay where they stood.
      const zoomOf = () => page.evaluate(() => document.querySelector('.react-flow__viewport').style.transform)
      const firstNode = () => page.locator('.react-flow__node').first().boundingBox()
      const zoomBefore = await zoomOf()
      const nodeBefore = await firstNode()
      await page.locator('#legend-trigger').click()
      await page.locator('.legend:not([hidden])').waitFor()
      assert.equal(await zoomOf(), zoomBefore, 'opening the key moved the view')
      const nodeAfter = await firstNode()
      assert(
        Math.abs(nodeAfter.x - nodeBefore.x) < 0.5 && Math.abs(nodeAfter.y - nodeBefore.y) < 0.5,
        `opening the key moved a block: ${JSON.stringify({ before: nodeBefore, after: nodeAfter })}`,
      )

      // The first Fit, with the keys: the view settles, the key stands, and no block of the diagram is under it.
      await fit.focus()
      await page.keyboard.press('Enter')
      await settled(page)
      assert.equal(await page.locator('.legend:not([hidden])').count(), 1, 'the Fit put the key away')

      const at = await page.evaluate(() => {
        const legend = document.querySelector('.legend:not([hidden])').getBoundingClientRect()
        const map = document.querySelector('.react-flow__minimap').getBoundingClientRect()
        const canvas = document.querySelector('.react-flow').getBoundingClientRect()
        const nodes = [...document.querySelectorAll('.react-flow__node')].map(node => node.getBoundingClientRect())
        return { legend, map, canvas, nodes }
      })
      const under = at.nodes.filter(node =>
        Math.max(0, Math.min(node.right, at.legend.right) - Math.max(node.left, at.legend.left)) *
          Math.max(0, Math.min(node.bottom, at.legend.bottom) - Math.max(node.top, at.legend.top)) > 0.5,
      )
      assert.equal(under.length, 0, `${under.length} of ${at.nodes.length} blocks stand under the key after the first Fit`)
      assert(at.legend.y >= at.canvas.y - 0.5 && at.legend.y + at.legend.height <= at.canvas.bottom + 0.5, `the key stands off the canvas: ${JSON.stringify({ legend: at.legend, canvas: at.canvas })}`)
      if (at.canvas.height >= 491) {
        assert(at.map.y - (at.legend.y + at.legend.height) >= 8, `the key stands ${at.map.y - (at.legend.y + at.legend.height)}px over the small map, and not above it`)
      } else {
        assert(at.canvas.bottom - (at.legend.y + at.legend.height) <= 32, `the key did not go back to the foot of a canvas too short for the room above the map: ${JSON.stringify({ legend: at.legend, canvas: at.canvas })}`)
      }
      assert(wrong.length === 0, `the page went wrong: ${wrong.join(' | ')}`)
      console.log(`${width} by ${height} with the small map and the key open: the first Fit left every block clear of the key, and the key above the map.`)

      // The talk, begun with the keys and left by its own stop control: the view is put back once the page
      // is the editing page again, where the key stands raised above the map and the map is drawn, and no
      // block of the diagram stands under the key. At 540 the key is at the foot of the canvas, for the
      // budget holds no room above the map there, and the hold is the same.
      await page.locator('.canvas-play').focus()
      await page.keyboard.press('Enter')
      await page.locator('.present').waitFor()
      assert.equal(await page.locator('.legend:not([hidden])').count(), 1, 'the talk put the key away')
      await settled(page)
      await page.getByRole('button', { name: 'Stop presenting' }).click()
      await page.locator('.present').waitFor({ state: 'detached' })
      await settled(page)
      assert.equal(await page.locator('.legend:not([hidden])').count(), 1, 'leaving the talk put the key away')
      const afterTalk = await page.evaluate(() => {
        const legend = document.querySelector('.legend:not([hidden])').getBoundingClientRect()
        const map = document.querySelector('.react-flow__minimap').getBoundingClientRect()
        const canvas = document.querySelector('.react-flow').getBoundingClientRect()
        const nodes = [...document.querySelectorAll('.react-flow__node')].map(node => node.getBoundingClientRect())
        return { legend, map, canvas, nodes }
      })
      const underThen = afterTalk.nodes.filter(node =>
        Math.max(0, Math.min(node.right, afterTalk.legend.right) - Math.max(node.left, afterTalk.legend.left)) *
          Math.max(0, Math.min(node.bottom, afterTalk.legend.bottom) - Math.max(node.top, afterTalk.legend.top)) > 0.5,
      )
      assert.equal(underThen.length, 0, `${underThen.length} of ${afterTalk.nodes.length} blocks stand under the key after the talk`)
      assert(afterTalk.map.y - (afterTalk.legend.y + afterTalk.legend.height) >= 8 || afterTalk.canvas.bottom - (afterTalk.legend.y + afterTalk.legend.height) <= 32, `the key stands neither above the small map nor at the foot after the talk: ${JSON.stringify({ legend: afterTalk.legend, map: afterTalk.map })}`)
      assert(wrong.length === 0, `the page went wrong after the talk: ${wrong.join(' | ')}`)
      console.log(`${width} by ${height}: the talk was left by its own control, and the view came back to a page where every block clears the key.`)
    } finally {
      await page.close()
    }
  }
}
