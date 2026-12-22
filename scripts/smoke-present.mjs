import assert from 'node:assert/strict'

/**
 * Waits for the talk to move to another step, so the camera's move is known to have been asked for before the
 * walk reads where it landed. Fails the wait when the step does not change.
 */
const stepChanged = (page, was) =>
  page.waitForFunction(
    (was) => {
      const text = document.querySelector('.present__count')?.textContent
      return text !== undefined && text !== was
    },
    was,
    { timeout: 5000 },
  )

/**
 * Waits for the camera to land and returns the zoom it settled at: the zoom must hold across five drawn frames.
 * A frame that moves resets the hold, so what the walk reads is the size the step settled at rather than a point
 * of the move to it. Fails the wait when the camera never settles.
 */
const landedZoom = (page) =>
  page.evaluate(async () => {
    const zoom = () => new DOMMatrix(getComputedStyle(document.querySelector('.react-flow__viewport')).transform).a
    let seen = zoom()
    let held = 0
    let waited = 0
    while (held < 5 && waited < 5000) {
      const began = performance.now()
      await new Promise((frame) => requestAnimationFrame(frame))
      waited += performance.now() - began
      const now = zoom()
      held = now === seen ? held + 1 : 0
      seen = now
    }
    if (held < 5) throw new Error('the camera never settled on a zoom')
    return seen
  })

/**
 * A talk on a laptop and on a phone: the progress marks on one row that holds them all, each drawn as a slim bar, the
 * caption card no taller than its words, and the view following a step to a size the step can be read at.
 */
export async function checkPresent(browser, url) {
  for (const [label, size, touch] of [
    ['desktop', { width: 1440, height: 900 }, false],
    ['phone', { width: 390, height: 844 }, true],
  ]) {
    // Less motion keeps the camera's move short; the zoom is read only once the camera has landed on the step.
    // Firefox has no mobile emulation to ask for, and is given the touch alone, as the smoke suite gives it.
    const page = await browser.newPage({ viewport: size, hasTouch: touch, reducedMotion: 'reduce', ...(touch && browser.browserType().name() !== 'firefox' ? { isMobile: true } : {}) })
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
            return { top: Math.round(box.top), left: box.left, right: box.right, width: box.width, end: tick.classList.contains('present__tick--end'), height: parseFloat(paint.height) }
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
      // A finger reaches the end as it reaches the step on screen.
      if (touch) {
        const end = marks.marks.find((mark) => mark.end)
        assert(end && end.width >= 43.5, `the end's target is ${end?.width}px wide: too small for a finger`)
      }
      // The end is a mark of the row like the others, and named for what it is.
      assert.equal(await page.locator('.present__ticks .present__tick--end').count(), 1, 'the end has no mark')
      assert.match(await page.locator('.present__tick--end').getAttribute('aria-label'), /end/i)

      // The caption card is no taller than its words, all of them, and the room they are given.
      const caption = await page.locator('.present__caption').evaluate((card) => {
        const style = getComputedStyle(card)
        const parts = [...card.children].map((child) => child.getBoundingClientRect().height)
        const gap = parseFloat(style.rowGap) || 0
        return {
          card: card.getBoundingClientRect().height,
          words: parts.reduce((sum, height) => sum + height, 0) + gap * Math.max(0, parts.length - 1),
          padding: parseFloat(style.paddingTop) + parseFloat(style.paddingBottom),
        }
      })
      assert(caption.card <= caption.words + caption.padding + 8, `the caption card is ${caption.card}px for ${caption.words}px of words: empty rows under them`)

      // A step fills the view with what it lights, rather than showing the whole diagram at the desk's margin.
      const first = await page.locator('.present__count').innerText()
      await page.getByRole('button', { name: 'Next', exact: true }).click()
      await stepChanged(page, first)
      const stepZoom = await landedZoom(page)
      const second = await page.locator('.present__count').innerText()
      const lit = await page.locator('.react-flow__node.is-lit').first().boundingBox()
      assert.notEqual(second, first, 'Next did not move to the next step')
      assert(stepZoom > 0.5, `a step is shown at ${stepZoom}: the whole diagram's size, not the step's`)
      assert(lit && lit.width >= 80, `the step's block is ${lit?.width}px wide on screen: too small to read`)

      // Back from the step after it returns to this one, at the size a step is shown at. The first step is the whole
      // diagram, so the way back is walked between two steps.
      await page.getByRole('button', { name: 'Next', exact: true }).click()
      await stepChanged(page, second)
      const third = await page.locator('.present__count').innerText()
      await page.getByRole('button', { name: 'Back', exact: true }).click()
      await stepChanged(page, third)
      const backZoom = await landedZoom(page)
      assert.equal(await page.locator('.present__count').innerText(), second, 'Back did not return to the step before')
      assert(backZoom > stepZoom * 0.9, `going back is shown at ${backZoom}, smaller than the step at ${stepZoom}`)

      // The bar stands inside the window, its marks above its own border.
      const bar = await page.locator('.present').boundingBox()
      assert(bar && bar.y >= 0 && bar.y + bar.height <= size.height + 0.5, `the bar stands past the window: ${JSON.stringify(bar)}`)

      // The keys move the talk along, and Esc puts it away again. The focus is taken off the controls first, so Space
      // is the talk's key and not a button's own.
      const stepNow = () => page.locator('.present__count').innerText().then((text) => Number(text.split('/')[0]))
      const now = await stepNow()
      await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur())
      await page.keyboard.press('Space')
      await page.waitForTimeout(150)
      assert.equal(await stepNow(), now + 1, 'Space did not move to the next step')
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
