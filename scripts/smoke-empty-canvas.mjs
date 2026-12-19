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
        assert(visible, `${name} is offscreen or covered at ${width}×${height}`)
      }

      if (width === 1440) {
        const footer = page.locator('.palette--compact .palette__packs')
        const packs = footer.getByRole('button')
        await packs.scrollIntoViewIfNeeded()
        assert(await footer.evaluate(el => el.scrollWidth <= el.clientWidth), 'pack control overflows the rail')
        await button('Review panel').click()
        await page.locator('#inspector-panel').waitFor({ state: 'hidden' })
        await page.locator('.palette__packs button').press('Enter')
        await page.locator('#inspector-panel').getByText('Packs', { exact: true }).first().waitFor()
      }

      const more = page.locator('.canvas-empty summary')
      await more.press('Enter')
      await button('GCP data lake').click({ trial: true })
      await more.press('Enter')

      const search = page.getByRole('textbox', { name: 'Search for a block to add' })
      if (width === 320 || !touch) {
        const viewing = page.locator('.canvas--viewing')
        await button('Add a block').press('Enter')
        await search.press('Escape')
        await page.locator('.canvas-empty button:focus').waitFor()
        assert(await button('Add a block').evaluate(el => el === document.activeElement))
        if (touch) {
          assert.equal(await viewing.count(), 1, 'Escape switched the phone to edit mode')
          await button('Add a block').tap()
          await search.waitFor()
          await page.touchscreen.tap(5, 75)
          await button('Add a block').waitFor()
          assert.equal(await viewing.count(), 1, 'outside tap switched the phone to edit mode')
        }
      }

      if (width === 375) {
        await button('Try a review').tap()
        await page.locator('.finding').first().waitFor()
        await page.locator('.react-flow__node').nth(6).waitFor()
        assert.equal(await page.locator('.canvas-empty').count(), 0)
        const question = page.locator('.finding').filter({ hasText: 'Notification service' }).filter({ hasText: 'downstream hangs' })
        const target = question.locator('.finding__target')
        assert.match(await target.innerText(), /Email provider/)
        assert(await target.evaluate(el => el.scrollWidth <= el.clientWidth), 'the connection name is clipped')
        await question.locator('.finding__main').tap()
        await question.locator('.finding__open').tap()
        await page.getByLabel('Timeout (ms)', { exact: true }).waitFor()
        assert.equal(await page.locator('.toast.is-success').count(), 0, 'opening message remains over the form')
        continue
      }

      if (touch) await button('Add a block').tap()
      else await button('Add a block').press('Enter')
      await search.fill('Service')
      if (touch) await page.getByRole('option').first().tap()
      else await search.press('Enter')
      await page.locator('.react-flow__node').waitFor()
      await page.locator('.react-flow__controls').waitFor()
      assert.equal(await page.locator('.canvas--viewing').count(), 0)
      assert.equal(await page.locator('.canvas-empty').count(), 0)
    } finally {
      await page.close()
    }
  }
}
