import assert from 'node:assert/strict'

/** The zoom of the view, read from what the canvas has drawn. */
const zoomOf = (page) =>
  page.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelector('.react-flow__viewport')).transform).a)

/**
 * A talk on a laptop and on a phone: the progress marks on one row that holds them all, each drawn as a slim bar, the
 * caption card no taller than its words, and the view following a step to a size the step can be read at.
 */
export async function checkPresent(browser, url) {
  for (const [label, size, touch] of [
    ['desktop', { width: 1440, height: 900 }, false],
    ['phone', { width: 390, height: 844 }, true],
  ]) {
    // Less motion makes the camera land at once, so the zoom is read after the step rather than during the move.
    const page = await browser.newPage({ viewport: size, hasTouch: touch, reducedMotion: 'reduce', ...(touch ? { isMobile: true } : {}) })
    page.setDefaultTimeout(5000)
    try {
      const wrong = []
      page.on('pageerror', (error) => wrong.push(error.message))
      await page.goto(`${url}?example=orders`, { waitUntil: 'load' })
      await page.locator('.react-flow__node').nth(6).waitFor()

      // On a phone the review covers the canvas, and the way into the talk with it.
      const review = page.getByRole('button', { name: 'Review panel' })
      if ((await review.isVisible().catch(() => false)) && (await review.getAttribute('aria-pressed')) === 'true') await review.click()
      const play = page.locator('.canvas-play')
      if (await play.isVisible().catch(() => false)) await play.click()
      else await page.getByRole('button', { name: 'Present a scenario' }).click()
      await page.locator('.present').waitFor()

      // Every step and the end on one row, all of them inside it, each painted as a slim mark and not as its whole target.
      const marks = await page.locator('.present__ticks').evaluate((ticks) => {
        const row = ticks.getBoundingClientRect()
        return {
          left: row.left,
          right: row.right,
          client: ticks.clientWidth,
          scroll: ticks.scrollWidth,
          marks: [...ticks.querySelectorAll('.present__tick')].map((tick) => {
            const box = tick.getBoundingClientRect()
            const paint = getComputedStyle(tick, '::before')
            return { top: Math.round(box.top), left: box.left, right: box.right, height: parseFloat(paint.height) }
          }),
        }
      })
      assert(marks.marks.length >= 2, 'the bar holds no progress marks')
      assert.equal(new Set(marks.marks.map((mark) => mark.top)).size, 1, 'the progress marks stand on more than one row')
      assert(marks.scroll <= marks.client + 1, `the progress marks ask for ${marks.scroll}px in a ${marks.client}px row: the rest is cut away`)
      for (const mark of marks.marks) {
        assert(mark.left >= marks.left - 0.5 && mark.right <= marks.right + 0.5, 'a progress mark stands outside its row')
        assert(mark.height <= 8, `a progress mark is painted ${mark.height}px tall: the whole target, not a mark`)
      }
      // The end is a mark of the row like the others, and named for what it is.
      assert.equal(await page.locator('.present__ticks .present__tick--end').count(), 1, 'the end has no mark')
      assert.match(await page.locator('.present__tick--end').getAttribute('aria-label'), /end/i)

      // The caption card is no taller than its words and the room they are given.
      const caption = await page.locator('.present__caption').evaluate((card) => {
        const style = getComputedStyle(card)
        return {
          card: card.getBoundingClientRect().height,
          text: card.querySelector('.present__text').getBoundingClientRect().height,
          padding: parseFloat(style.paddingTop) + parseFloat(style.paddingBottom),
        }
      })
      assert(caption.card <= caption.text + caption.padding + 12, `the caption card is ${caption.card}px for ${caption.text}px of words: empty rows under them`)

      // A step fills the view with what it lights, rather than showing the whole diagram at the desk's margin.
      await page.getByRole('button', { name: 'Next' }).click()
      await page.waitForTimeout(150)
      const stepZoom = await zoomOf(page)
      const lit = await page.locator('.react-flow__node.is-lit').first().boundingBox()
      assert(stepZoom > 0.5, `a step is shown at ${stepZoom}: the whole diagram's size, not the step's`)
      assert(lit && lit.width >= 80, `the step's block is ${lit?.width}px wide on screen: too small to read`)

      // The bar stands inside the window, its marks above its own border.
      const bar = await page.locator('.present').boundingBox()
      assert(bar && bar.y >= 0 && bar.y + bar.height <= size.height + 0.5, `the bar stands past the window: ${JSON.stringify(bar)}`)

      // The keys move the talk along, and Esc puts it away again.
      const count = await page.locator('.present__count').innerText()
      await page.keyboard.press('Space')
      await page.waitForTimeout(150)
      assert.notEqual(await page.locator('.present__count').innerText(), count, 'Space did not move to the next step')
      await page.keyboard.press('Escape')
      // A browser that gave the talk the whole screen takes the first Esc to leave it; the next leaves the talk.
      await page.waitForTimeout(400)
      if (await page.locator('.present').isVisible().catch(() => false)) await page.keyboard.press('Escape')
      await page.locator('.present').waitFor({ state: 'detached' })

      assert(wrong.length === 0, `the page went wrong: ${wrong.join(' | ')}`)
      console.log(`${label} ${size.width} by ${size.height}: the marks fit one row as slim bars, the caption fits its words, and a step is shown at ${stepZoom}.`)
    } finally {
      await page.close()
    }
  }
}
