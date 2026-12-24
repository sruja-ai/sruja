import assert from 'node:assert/strict'

/*
 * Where the window has no room for both panels, the canvas shows a button that opens the blocks panel, and the panel's own
 * header puts it away again (#649). Each takes the other's place, so the focus goes from one to the other.
 */
export async function checkBlocksButton(browser, url) {
  for (const viewport of [{ width: 900, height: 700 }, { width: 751, height: 715 }, { width: 600, height: 800 }, { width: 390, height: 844 }]) {
    const touch = viewport.width === 390
    const at = `${viewport.width}px`
    const page = await browser.newPage({ viewport, hasTouch: touch, reducedMotion: 'reduce' })
    page.setDefaultTimeout(5000)
    const activate = (locator) => (touch ? locator.tap() : locator.click())
    const button = (name) => page.getByRole('button', { name, exact: true })
    const show = button('Show the blocks panel')
    try {
      await page.goto(url)
      await activate(button('Try a review'))
      await page.locator('.react-flow__node').nth(6).waitFor()
      // On a phone the review covers the canvas, so it is put away first.
      if (touch) {
        await activate(button('Review panel'))
        await page.locator('.canvas-play').waitFor()
        assert.equal(await show.count(), 0, `${at}: a diagram that is only looked at offers its blocks`)
        // The panel can still be opened from More, for its map. Its blocks wait until the diagram is edited.
        await activate(button('More'))
        const showFromMore = page.locator('.popover').getByText('Show the blocks panel', { exact: true })
        if (!(await showFromMore.isVisible())) await activate(page.locator('.popover').getByText('View', { exact: true }))
        await activate(showFromMore)
        await page.keyboard.press('Escape')
        await page.locator('.popover').waitFor({ state: 'detached' })
        const panel = page.locator('.palette')
        await panel.getByText('This diagram is view-only, so no block can be added.').waitFor()
        assert.equal(await button('Add Database').count(), 0, `${at}: a view-only diagram offers a block to add`)
        await activate(panel.getByRole('button', { name: 'Edit diagram', exact: true }))
        await page.locator('#palette-tab-blocks:focus').waitFor()
        await button('Add Database').waitFor()
        await activate(button('Hide the blocks panel'))
      }
      await show.waitFor()
      const [box, play] = [await show.boundingBox(), await page.locator('.canvas-play').boundingBox()]
      assert(box && play && box.x + box.width <= play.x, `${at}: the blocks button and the way into a talk overlap: ${JSON.stringify({ box, play })}`)
      const least = touch ? 44 : 32
      assert(box.width >= least && box.height >= least, `${at}: the blocks button is ${box.width} by ${box.height}`)

      await activate(show)
      await page.locator('#palette-tab-blocks:focus').waitFor()
      assert.equal(await show.count(), 0, `${at}: the button stays while the panel is on show`)
      assert.equal(await button('Add Database').count(), 1, `${at}: the panel shows no blocks`)
      await activate(button('Hide the blocks panel'))
      await page.locator('#show-blocks-panel:focus').waitFor()

      await page.keyboard.press('Enter')
      await page.locator('#palette-tab-blocks:focus').waitFor()
      await button('Hide the blocks panel').press('Enter')
      await page.locator('#show-blocks-panel:focus').waitFor()
    } finally {
      await page.close()
    }
  }
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  try {
    await page.goto(url)
    await page.locator('.canvas-empty').waitFor()
    assert.equal(await page.locator('.canvas-blocks').count(), 0, '1440px: a wide window shows the blocks button')
  } finally {
    await page.close()
  }
  console.log('Blocks button: from 390 to 900 wide the canvas opens the blocks panel and the panel puts itself away, by pointer and by keys, and a wide window is as it was.')
}
