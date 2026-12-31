import assert from 'node:assert/strict'
import { resumeIfLanded } from './smoke-landing.mjs'

/**
 * The key to the diagram, as the issue asks for it: at the width of a laptop it opens above the Legend button at the
 * right end of the line under the canvas, moving no block and no zoom; the Escape of a quick-add box, a menu or a talk
 * is that surface's own and leaves the key standing; Escape puts it away and gives the focus back to that button; a
 * press outside it or on the button again puts it away too; and a visit starts with it closed. On a canvas too narrow
 * for it beside the diagram (390 and 320 wide, touched) it is a sheet along the foot, every line of it reachable, with
 * a close control a finger can hit. With the small map drawn, the key stands above it, and not over it.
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
    assert.equal(await zoomOf(), settled, 'the view did not stand still before the key was asked for')

    const zoomBefore = await zoomOf()
    const nodeBefore = await firstNode()

    await desktop.locator('#legend-trigger').click()
    await desktop.locator('.legend').waitFor()
    // Opening the key is no reason for the view to move: the zoom stays, and the blocks stay where they stood,
    // at once and a moment later, for whatever the page settles of its own after the key arrives.
    assert.equal(await zoomOf(), zoomBefore, 'opening the key moved the view')
    const nodeAfter = await firstNode()
    assert(
      Math.abs(nodeAfter.x - nodeBefore.x) < 0.5 && Math.abs(nodeAfter.y - nodeBefore.y) < 0.5,
      `opening the key moved a block: ${JSON.stringify({ before: nodeBefore, after: nodeAfter })}`,
    )
    await desktop.waitForTimeout(400)
    assert.equal(await zoomOf(), zoomBefore, 'the view moved after the key opened')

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

    // The keys belong first to whatever else holds them: the quick-add box, the More menu and a talk each take
    // the Escape that would put the key away, and the key stands for the next press. Each is opened with the
    // keys, so that no press outside the key puts it away on the way in.
    await desktop.keyboard.press('a')
    await desktop.locator('.quick-add').waitFor()
    await desktop.keyboard.press('Escape')
    await desktop.locator('.quick-add').waitFor({ state: 'detached' })
    assert.equal(await desktop.locator('.legend').count(), 1, 'the key went away with the quick-add box')

    await desktop.getByRole('button', { name: 'More', exact: true }).focus()
    await desktop.keyboard.press('Enter')
    await desktop.locator('.popover').waitFor()
    await desktop.keyboard.press('Escape')
    await desktop.locator('.popover').waitFor({ state: 'detached' })
    assert.equal(await desktop.locator('.legend').count(), 1, 'the key went away with the More menu')

    // A talk takes the keys, and the key stands through it. It is begun with the keys, and left by its own
    // control: a press outside the key while a talk is on is the talk's, and puts no key away.
    await desktop.locator('.canvas-play').focus()
    await desktop.keyboard.press('Enter')
    await desktop.locator('.present').waitFor()
    assert.notEqual(await desktop.evaluate(() => document.activeElement?.id ?? ''), 'legend', 'the talk pulled the focus into the key')
    await desktop.getByRole('button', { name: 'Stop presenting' }).click()
    await desktop.locator('.present').waitFor({ state: 'detached' })
    assert.equal(await desktop.locator('.legend').count(), 1, 'the key went away with the talk')

    // Escape puts it away, and the focus goes back to the button that asked for it. The talk above gave the
    // focus back to its own button on the way out, so the key is spoken to again first: with the focus on it,
    // Escape is the key's, and not the canvas's own clearing of the selection.
    await desktop.locator('.legend').focus()
    await desktop.keyboard.press('Escape')
    await desktop.locator('.legend').waitFor({ state: 'detached' })
    assert.equal(await desktop.evaluate(() => document.activeElement?.id), 'legend-trigger', 'Escape did not give the focus back to the Legend button')

    // A press outside it puts it away too: open it, and press on the line under the canvas — not on the
    // button that owns it, and not on the canvas, where a block of a future example might sit.
    await desktop.locator('#legend-trigger').click()
    await desktop.locator('.legend').waitFor()
    await desktop.locator('.statusbar__totals').click()
    await desktop.locator('.legend').waitFor({ state: 'detached' })

    // The footer opens searchable help and takes keyboard focus back on Escape.
    await desktop.getByRole('button', { name: 'Help', exact: true }).press('Enter')
    await desktop.locator('#shortcut-search:focus').waitFor()
    await desktop.getByRole('link', { name: /Documentation/ }).first().waitFor()
    await desktop.keyboard.press('Escape')
    await desktop.locator('#status-help:focus').waitFor()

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

    // The key's own close control puts it away in a talk as well, and the talk keeps the keys it has: the
    // button under the canvas is not where the focus goes, for the talk holds the keys.
    await desktop.locator('#legend-trigger').click()
    await desktop.locator('.legend').waitFor()
    await desktop.locator('.canvas-play').focus()
    await desktop.keyboard.press('Enter')
    await desktop.locator('.present').waitFor()
    await desktop.locator('.legend__header .icon-button').click()
    await desktop.locator('.legend').waitFor({ state: 'detached' })
    assert.notEqual(await desktop.locator('.present').count(), 0, 'the talk ended with the key')
    assert.notEqual(await desktop.evaluate(() => document.activeElement?.id ?? ''), 'legend-trigger', 'the key handed the keys of a talk to the button under the canvas')
    await desktop.getByRole('button', { name: 'Stop presenting' }).click()
    await desktop.locator('.present').waitFor({ state: 'detached' })

    assert(wrong.length === 0, `the page went wrong: ${wrong.join(' | ')}`)
    console.log('1440 by 900: the key opened above the Legend button without moving the view, Escape gave the focus back to the button, and a reload started with it closed.')
  } finally {
    await desktop.close()
  }

  for (const [width, height, overflows] of [[390, 844, false], [320, 681, true]]) {
    const phone = await browser.newPage({ viewport: { width, height }, hasTouch: true, reducedMotion: 'reduce' })
    phone.setDefaultTimeout(4000)
    try {
      const wrong = []
      phone.on('pageerror', (error) => wrong.push(error.message))
      await phone.goto(`${url}?example=orders`, { waitUntil: 'load' })
      await resumeIfLanded(phone)
      await phone.locator('.react-flow__node').nth(6).waitFor()
      await phone.locator('#legend-trigger').click()
      await phone.locator('.legend').waitFor()

      const sheet = await phone.locator('.legend').boundingBox()
      // As wide as the canvas less a margin each side: a sheet, and not the cramped strip it was.
      assert(sheet.x >= -0.5 && sheet.x + sheet.width <= width + 0.5, `the key stands past a side of the window: ${JSON.stringify(sheet)}`)
      assert(sheet.width > width * 0.8, `the key is ${sheet.width} wide on a ${width}-wide canvas: not a readable sheet`)

      // Rolled to the foot of the sheet, and nothing of it cut out of reach: whatever of it overflows is
      // scrolled, its last line stands inside the sheet's own visible box, and the close control stood at
      // its top through the scroll.
      const rolled = await phone.evaluate(() => {
        const sheet = document.querySelector('.legend')
        const overflowed = sheet.scrollHeight > sheet.clientHeight + 1
        sheet.scrollTop = sheet.scrollHeight
        const box = sheet.getBoundingClientRect()
        const items = [...sheet.querySelectorAll('.legend__item')].map((item) => item.getBoundingClientRect())
        return { box, overflowed, scroll: sheet.scrollTop, items, close: sheet.querySelector('.icon-button')?.getBoundingClientRect() }
      })
      assert(rolled.items.length > 0, 'the key holds no lines on the phone')
      const last = rolled.items.at(-1)
      assert(last.bottom <= rolled.box.bottom + 0.5, `the key's last line reaches past the sheet: ${JSON.stringify(last)}`)
      assert.equal(rolled.overflowed, overflows, `the sheet ${overflows ? 'was to hold more than it showed' : 'was not to overflow'} at ${width} wide`)
      if (rolled.overflowed) assert(rolled.scroll > 0, `the sheet held more than it showed, and the scroll did not reach the end at ${width} wide`)
      assert(rolled.close.width >= 43.5 && rolled.close.height >= 43.5, `the key's close control is ${rolled.close.width} by ${rolled.close.height}: too small for a finger`)
      assert(rolled.close.top >= rolled.box.top - 0.5 && rolled.close.top - rolled.box.top <= 20, `the key's close control did not stand at the top of the sheet: ${rolled.close.top - rolled.box.top}px from it`)
      assert(rolled.close.bottom <= rolled.box.bottom + 0.5, `the key's close control left the sheet on the scroll: ${JSON.stringify({ close: rolled.close, box: rolled.box })}`)

      await phone.locator('.legend__header .icon-button').click()
      await phone.locator('.legend').waitFor({ state: 'detached' })
      assert(wrong.length === 0, `the page went wrong: ${wrong.join(' | ')}`)
      console.log(`${width} by ${height} with touch: the key is a sheet along the foot, its last line reached scrolled, and a close control a finger can hit put it away.`)
    } finally {
      await phone.close()
    }
  }

  // With the small map drawn, the key stands above it, and not over it, at the same right edge — and on a
  // canvas too short for the room above the map, the key goes back to the foot, whole within the canvas.
  for (const [width, height] of [[1440, 900], [681, 320]]) {
    const mapped = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' })
    mapped.setDefaultTimeout(4000)
    try {
      const wrong = []
      mapped.on('pageerror', (error) => wrong.push(error.message))
      await mapped.goto(`${url}?example=orders`, { waitUntil: 'load' })
      await mapped.locator('.react-flow__node').nth(6).waitFor()
      await mapped.getByRole('button', { name: 'More', exact: true }).click()
      await mapped.locator('.popover').waitFor()
      await mapped.getByRole('button', { name: /mini-map/i }).first().click()
      await mapped.keyboard.press('Escape')
      await mapped.locator('.react-flow__minimap').waitFor()
      await mapped.locator('#legend-trigger').click()
      await mapped.locator('.legend:not([hidden])').waitFor()
      const at = await mapped.evaluate(() => ({
        legend: document.querySelector('.legend').getBoundingClientRect(),
        map: document.querySelector('.react-flow__minimap').getBoundingClientRect(),
        canvas: document.querySelector('.canvas').getBoundingClientRect(),
      }))
      const clearance = at.map.y - (at.legend.y + at.legend.height)
      assert(at.legend.y >= at.canvas.y - 0.5 && at.legend.y + at.legend.height <= at.canvas.bottom + 0.5, `the key stands off the canvas over the small map: ${JSON.stringify({ legend: at.legend, canvas: at.canvas })}`)
      if (height >= 800) {
        assert(clearance >= 8, `the key stands ${clearance.toFixed(1)}px over the small map, and not above it: ${JSON.stringify(at)}`)
        assert(Math.abs(at.legend.x + at.legend.width - (at.map.x + at.map.width)) <= 2, 'the key and the small map do not share the same right edge')
        console.log(`${width} by ${height} with the small map drawn: the key stands above it and not over it, at the same right edge.`)
      } else {
        assert(at.canvas.bottom - (at.legend.y + at.legend.height) <= 32, `the key did not go back to the foot on a short canvas: ${JSON.stringify({ legend: at.legend, canvas: at.canvas })}`)
        console.log(`${width} by ${height} with the small map drawn on a short canvas: the key stands whole at the foot.`)
      }
      assert(wrong.length === 0, `the page went wrong: ${wrong.join(' | ')}`)
    } finally {
      await mapped.close()
    }
  }
}
