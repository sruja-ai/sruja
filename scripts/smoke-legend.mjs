import assert from 'node:assert/strict'

/**
 * The key to the diagram, as the issue asks for it: at the width of a laptop it opens above the Legend button at the
 * right end of the line under the canvas, moving no block and no zoom; Escape puts it away and gives the focus back to
 * that button; a press on the button again puts it away too; and a visit starts with it closed. On a canvas too narrow
 * for it beside the diagram (390 and 320 wide, touched) it is a sheet along the foot, every line of it reachable, with
 * a close control a finger can hit.
 */
export async function checkLegend(browser, url) {
  const desktop = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  desktop.setDefaultTimeout(4000)
  try {
    const wrong = []
    desktop.on('pageerror', (error) => wrong.push(error.message))
    await desktop.goto(`${url}?example=orders`, { waitUntil: 'load' })
    await desktop.locator('.react-flow__node').nth(6).waitFor()
    const zoomOf = () => desktop.evaluate(() => document.querySelector('.react-flow__viewport').style.transform)
    const firstNode = () => desktop.locator('.react-flow__node').first().boundingBox()
    // The example settles into its first view as it loads: the fonts come in and the first fit is drawn to them.
    // The key is asked for only once the view stands still — the zoom read twice, a quarter second apart, and
    // the same both times — so what moves next is the key's doing alone.
    await desktop.evaluate(() => document.fonts.ready)
    await desktop.locator('#legend-trigger').waitFor()
    let settled = null
    for (let at = 0; at < 8; at++) {
      const zoom = await zoomOf()
      if (zoom === settled) break
      settled = zoom
      await desktop.waitForTimeout(250)
    }

    const zoomBefore = await zoomOf()
    const nodeBefore = await firstNode()

    await desktop.locator('#legend-trigger').click()
    await desktop.locator('.legend').waitFor()
    // Opening the key is no reason for the view to move: the zoom stays, and the blocks stay where they stood.
    assert.equal(await zoomOf(), zoomBefore, 'opening the key moved the view')
    const nodeAfter = await firstNode()
    assert(
      Math.abs(nodeAfter.x - nodeBefore.x) < 0.5 && Math.abs(nodeAfter.y - nodeBefore.y) < 0.5,
      `opening the key moved a block: ${JSON.stringify({ before: nodeBefore, after: nodeAfter })}`,
    )

    const legend = await desktop.locator('.legend').boundingBox()
    const trigger = await desktop.locator('#legend-trigger').boundingBox()
    const canvas = await desktop.locator('.canvas').boundingBox()
    // It stands above the button that asked for it, at the right end of the canvas — the canvas's own right
    // edge, past which no panel's room reaches — and never past that edge or below the line under the canvas.
    assert(legend.x + legend.width <= canvas.x + canvas.width + 0.5, `the key stands past the right of the canvas: ${JSON.stringify({ legend, canvas })}`)
    assert(canvas.x + canvas.width - (legend.x + legend.width) <= 32, `the key does not stand at the right end of the canvas: ${JSON.stringify({ legend, canvas })}`)
    assert(legend.x >= canvas.x + canvas.width / 2, `the key stands left of the middle of the canvas: ${JSON.stringify({ legend, canvas })}`)
    assert(legend.y + legend.height <= trigger.y + 1, `the key does not stand above the line under the canvas: ${JSON.stringify({ legend, trigger })}`)
    assert(legend.width > 200, `the key is ${legend.width} wide on a laptop: too cramped to read`)

    // Escape puts it away, and the focus goes back to the button that asked for it.
    await desktop.keyboard.press('Escape')
    await desktop.locator('.legend').waitFor({ state: 'detached' })
    assert.equal(await desktop.evaluate(() => document.activeElement?.id), 'legend-trigger', 'Escape did not give the focus back to the Legend button')

    // A press outside it puts it away too: open it, and press on the line under the canvas — not on the
    // button that owns it, and not on the canvas, where a block of a future example might sit.
    await desktop.locator('#legend-trigger').click()
    await desktop.locator('.legend').waitFor()
    await desktop.locator('.statusbar__hint').click()
    await desktop.locator('.legend').waitFor({ state: 'detached' })

    // The button that owns it puts it away as well: open, and press it again.
    await desktop.locator('#legend-trigger').click()
    await desktop.locator('.legend').waitFor()
    await desktop.locator('#legend-trigger').click()
    await desktop.locator('.legend').waitFor({ state: 'detached' })

    // A visit starts with the key closed, whatever the last one left showing.
    await desktop.locator('#legend-trigger').click()
    await desktop.locator('.legend').waitFor()
    await desktop.reload()
    await desktop.locator('.react-flow__node').nth(6).waitFor()
    assert.equal(await desktop.locator('.legend').count(), 0, 'the key was still open after a reload')
    assert.equal(await desktop.locator('#legend-trigger').getAttribute('aria-pressed'), 'false', 'the Legend button does not say the key is closed after a reload')

    assert(wrong.length === 0, `the page went wrong: ${wrong.join(' | ')}`)
    console.log('1440 by 900: the key opened above the Legend button without moving the view, Escape gave the focus back to the button, and a reload started with it closed.')
  } finally {
    await desktop.close()
  }

  for (const [width, height] of [[390, 844], [320, 681]]) {
    const phone = await browser.newPage({ viewport: { width, height }, hasTouch: true, reducedMotion: 'reduce' })
    phone.setDefaultTimeout(4000)
    try {
      const wrong = []
      phone.on('pageerror', (error) => wrong.push(error.message))
      await phone.goto(`${url}?example=orders`, { waitUntil: 'load' })
      await phone.locator('.react-flow__node').nth(6).waitFor()
      await phone.locator('#legend-trigger').click()
      await phone.locator('.legend').waitFor()

      const sheet = await phone.locator('.legend').boundingBox()
      // As wide as the canvas less a margin each side: a sheet, and not the cramped strip it was.
      assert(sheet.x >= -0.5 && sheet.x + sheet.width <= width + 0.5, `the key stands past a side of the window: ${JSON.stringify(sheet)}`)
      assert(sheet.width > width * 0.8, `the key is ${sheet.width} wide on a ${width}-wide canvas: not a readable sheet`)

      // Rolled to the foot of the canvas, and nothing of it cut out of reach: scrolled to the end, its last line
      // stands inside the window.
      const rolled = await phone.evaluate(() => {
        const sheet = document.querySelector('.legend')
        sheet.scrollTop = sheet.scrollHeight
        const canvas = document.querySelector('.canvas').getBoundingClientRect()
        const items = [...sheet.querySelectorAll('.legend__item')].map((item) => item.getBoundingClientRect())
        return { canvas, items, close: sheet.querySelector('.icon-button')?.getBoundingClientRect() }
      })
      assert(rolled.items.length > 0, 'the key holds no lines on the phone')
      const last = rolled.items.at(-1)
      assert(last.bottom <= rolled.canvas.bottom + 0.5, `the key's last line reaches past the canvas: ${JSON.stringify(last)}`)
      assert(rolled.close && rolled.close.width >= 43.5 && rolled.close.height >= 43.5, `the key's close control is ${rolled.close.width} by ${rolled.close.height}: too small for a finger`)

      await phone.locator('.legend__header .icon-button').click()
      await phone.locator('.legend').waitFor({ state: 'detached' })
      assert(wrong.length === 0, `the page went wrong: ${wrong.join(' | ')}`)
      console.log(`${width} by ${height} with touch: the key is a sheet along the foot, its last line reached scrolled, and a close control a finger can hit put it away.`)
    } finally {
      await phone.close()
    }
  }
}
