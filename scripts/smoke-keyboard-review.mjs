import assert from 'node:assert/strict'

/** Follow the review as a keyboard user. Never call focus() to bypass the tab order. */
export async function checkKeyboardReview(browser, url) {
  for (const width of [1440, 375]) {
    const page = await browser.newPage({ viewport: { width, height: width === 375 ? 812 : 900 }, reducedMotion: 'reduce' })
    page.setDefaultTimeout(5000)
    // WebKit uses Option+Tab to include buttons when full keyboard access is off.
    const tab = browser.browserType().name() === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab'
    const press = key => page.keyboard.press(key)
    const button = name => page.getByRole('button', { name, exact: true })
    const reach = async (target, label, limit) => {
      await target.waitFor()
      for (let tabs = 0; tabs <= limit; tabs++) {
        if (await target.evaluate(el => el === document.activeElement)) {
          await page.waitForFunction(() => {
            const el = document.activeElement
            const box = el.getBoundingClientRect()
            return el.matches(':focus-visible') && el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
          })
          return tabs
        }
        if (tabs < limit) await press(tab)
      }
      assert.fail(`${width}px: could not reach ${label} in ${limit} Tab presses`)
    }

    try {
      await page.goto(url)
      await page.locator('.canvas-empty__actions button:first-child:enabled').waitFor()
      await press(tab)
      await reach(button('Skip to canvas'), 'skip navigation', 0)
      await press(tab)
      await reach(button('Skip to review'), 'skip to review', 0)
      await press('Enter')
      await page.locator('#tab-review:focus').waitFor()
      await press('ArrowRight')
      await page.locator('#tab-properties:focus').waitFor()
      await press('ArrowLeft')
      await page.locator('#tab-review:focus').waitFor()

      await page.goto(url)
      await page.locator('.canvas-empty__actions button:first-child:enabled').waitFor()
      await press(tab)
      await press('Enter')
      await page.locator('.canvas-empty__actions button:focus').waitFor()
      await reach(button('Try a review'), 'Try a review', 0)
      await press(tab)
      await reach(button('Add a block'), 'Add a block', 0)
      await press('Enter')
      await page.locator('#quick-add-search:focus').waitFor()
      await press('Escape')
      await page.locator('#empty-add-block:focus').waitFor()
      await press('Shift+' + tab)
      await reach(button('Try a review'), 'Try a review', 0)
      await press('Enter')

      const question = page.locator('.finding').filter({ hasText: 'Notification service' }).filter({ hasText: 'What happens when the downstream hangs?' })
      await page.locator('.finding__main:focus').waitFor()
      await reach(question.locator('.finding__main'), 'first question', 0)
      await press('Enter')
      // From the card's button: the way into the why, Answer and Put aside, then the link. The two actions are stops now that they are on show at rest.
      await reach(question.locator('.finding__open'), 'properties link', 4)
      await press('Enter')
      const timeout = page.getByLabel('Timeout (ms)', { exact: true })
      await page.locator('[data-review-field] input:focus').waitFor()
      await reach(timeout, 'Timeout', 0)
      await press('ControlOrMeta+a')
      await page.keyboard.type('1500')
      // The way back for the keyboard stands right after the field, out of sight until reached; the bar at the top is the
      // pointer's. From the field it is the same few Tabs it always was.
      const back = await reach(page.locator('[data-review-field]').getByRole('button', { name: 'Back to review', exact: true }), 'return to review', 4)
      await press('Enter')
      await page.locator('.finding__main:focus').waitFor()
      assert.equal(await question.count(), 0, 'the edited connection still has its timeout question')
      console.log(`Keyboard review at ${width}px: one Tab to skip navigation, direct focus on the first question and Timeout, ${back} Tabs back to Review.`)
    } finally {
      await page.close()
    }
  }
}
