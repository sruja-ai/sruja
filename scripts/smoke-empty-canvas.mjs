import assert from 'node:assert/strict'

/** Start with fresh storage so an example link cannot bypass the empty canvas. */
export async function checkEmptyCanvas(browser, url) {
  for (const [width, height] of [[320, 480], [375, 812], [667, 320], [768, 1024], [1440, 900]]) {
    const touch = width < 900
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: touch, reducedMotion: 'reduce' })
    page.setDefaultTimeout(5000)
    const button = name => page.getByRole('button', { name, exact: true })
    try {
      await page.goto(url)
      await button('Try a review').waitFor()
      assert.equal(await page.locator('.canvas-empty').getByRole('button').count(), 2)
      assert.equal(await page.locator('.react-flow__controls').count(), 0)
      for (const name of ['Try a review', 'Add a block']) {
        const visible = await button(name).evaluate(element => {
          const box = element.getBoundingClientRect()
          return element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
        })
        assert(visible, `${name} is covered at ${width}×${height}`)
      }

      const more = page.locator('.canvas-empty summary')
      await more.press('Enter')
      await button('GCP data lake').click({ trial: true })
      await more.press('Enter')

      if (width === 375) {
        await button('Try a review').tap()
        await page.locator('.finding').first().waitFor()
        await page.locator('.react-flow__node').nth(6).waitFor()
        continue
      }

      if (touch) await button('Add a block').tap()
      else await button('Add a block').press('Enter')
      const search = page.getByRole('textbox', { name: 'Search for a block to add' })
      await search.fill('Service')
      if (touch) await page.getByRole('option').first().tap()
      else await search.press('Enter')
      await page.locator('.react-flow__node').waitFor()
      await page.locator('.react-flow__controls').waitFor()
      assert.equal(await page.locator('.canvas-empty').count(), 0)
    } finally {
      await page.close()
    }
  }
}
