import assert from 'node:assert/strict'

const fullName = 'Customer Order Processing'

function drawing(withChild) {
  const empty = { version: 1, nodes: [], edges: [], layout: {}, dismissed: [], packs: [{ id: 'core', version: '1.0.0' }], level: 'containers' }
  const model = {
    ...empty,
    nodes: [
      { id: 'orders', type: 'service', name: fullName, props: {}, ...(withChild && { opens: 'inside' }) },
      { id: 'api', type: 'service', name: 'API', props: {} },
    ],
    // The API takes the space above Orders, so the name would normally go below it.
    layout: { orders: { x: 0, y: 0, w: 140, h: 128 }, api: { x: 0, y: -120, w: 140, h: 80 } },
  }
  const viewport = withChild ? { x: 600, y: 320, zoom: 0.4 } : { x: 1230, y: 680, zoom: 0.4 }
  const root = { id: 'root', name: 'Orders', systemId: 'sys', savedAt: Date.now(), parent: null, viewport, model }
  const diagrams = [root]
  if (withChild) diagrams.push({ ...root, id: 'inside', name: 'Inside orders', parent: { diagramId: 'root', blockId: 'orders' }, model: empty })
  const now = new Date().toISOString()
  return {
    version: 3, open: 'root', diagrams, prefs: { panelOpen: false, paletteOpen: false },
    systems: { sys: { id: 'sys', name: 'Orders', rootDiagramId: 'root', createdAt: now, updatedAt: now } },
    lastOpenedSystemId: 'sys',
  }
}

async function checkName(page, reason) {
  // Wait for the idle layout to be valid, not just for a label from the previous layout to exist.
  await page.waitForFunction(() => {
    const label = document.querySelector('.zoom-floating-label[data-for="orders"]:not(.is-primary)')
    if (!label) return false
    const r = label.getBoundingClientRect()
    const canvas = document.querySelector('.canvas').getBoundingClientRect()
    if (r.left < canvas.left || r.right > canvas.right || r.top < canvas.top || r.bottom > canvas.bottom) return false
    return [...document.querySelectorAll('.block, .opens-marker, .legend, .react-flow__panel')].every((other) => {
      const b = other.getBoundingClientRect()
      return b.right <= r.left || b.left >= r.right || b.bottom <= r.top || b.top >= r.bottom
    })
  }, null, { timeout: 3000 }).catch(error => { throw new Error(reason, { cause: error }) })
  const label = page.locator('.zoom-floating-label[data-for="orders"]')
  assert.equal(await label.textContent(), fullName)
  assert(await label.evaluate(el => el.scrollWidth <= el.clientWidth), reason)
}

export async function checkZoomNames(browser, url) {
  for (const withChild of [true, false]) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
    try {
      await page.addInitScript(data => {
        localStorage.setItem('sruja', JSON.stringify(data))
        localStorage.setItem('sruja:tips', 'put away')
      }, drawing(withChild))
      await page.goto(url)
      await page.locator('.canvas[data-zoom-detail="low"]').waitFor()
      if (withChild) {
        await page.locator('.opens-marker').waitFor()
        await checkName(page, 'the full name must clear the child diagram marker')
        continue
      }
      // A manual pan keeps the view fixed when the window narrows.
      await page.mouse.move(350, 300)
      await page.mouse.down()
      await page.mouse.move(358, 300, { steps: 4 })
      await page.mouse.up()
      await checkName(page, 'the name should be visible after panning')
      await page.locator('#legend-trigger').click()
      await page.locator('.legend').waitFor()
      await checkName(page, 'the name must clear the open legend')
      await page.keyboard.press('Escape')
      await page.locator('.legend').waitFor({ state: 'hidden' })
      await checkName(page, 'the name should return after closing the legend')
      await page.setViewportSize({ width: 1300, height: 900 })
      await checkName(page, 'the name must remain inside the narrower canvas')
    } finally {
      await page.close()
    }
  }
}
