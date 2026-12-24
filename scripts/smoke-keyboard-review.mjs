import assert from 'node:assert/strict'
import { cardOf, openExampleReview } from './smoke-review-return.mjs'

/** Reset and Clear go away once pressed: the field they acted on takes the focus, with its new value, on a connection and on a block. */
export async function checkFieldActionFocus(browser, url) {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 375, height: 812 }]) {
    const page = await browser.newPage({ viewport, reducedMotion: 'reduce' })
    page.setDefaultTimeout(5000)
    const button = name => page.getByRole('button', { name, exact: true })
    /** Types a value into the field, presses one of its buttons with the keyboard, and reads what then has the focus. */
    const pressAfterTyping = async (label, typed, action) => {
      const input = page.getByRole('textbox', { name: label, exact: true })
      await input.fill(typed)
      await input.press('Enter')
      await button(`${action} ${label}`).focus()
      await page.keyboard.press('Enter')
      await button(`${action} ${label}`).waitFor({ state: 'detached' })
      const focused = await page.evaluate(() => {
        const el = document.activeElement
        return { label: el.getAttribute('aria-label'), value: el.value, shown: el.matches(':focus-visible') }
      })
      assert.equal(focused.label, label, `${viewport.width}px: ${action} ${label} left the focus on ${focused.label ?? 'nothing'}`)
      assert(focused.shown, `${viewport.width}px: ${label} is not shown as focused after ${action}`)
      assert.equal(focused.value, await input.inputValue())
      assert.notEqual(focused.value, typed, `${viewport.width}px: ${label} kept its value after ${action}`)
      return focused.value
    }
    try {
      await page.goto(url)
      await openExampleReview(page, target => target.click())
      const question = cardOf(page, 'What happens when the downstream hangs?', 'Notification service → Email provider')
      await question.locator('.finding__main').click()
      if (viewport.width < 600) await button('Review panel').click()
      await question.locator('.finding__open').click()
      assert.equal(await pressAfterTyping('Timeout (ms)', '1500', 'Clear'), '')
      await pressAfterTyping('Timeout (ms)', '1500', 'Reset')

      if (viewport.width < 600) await button('Review panel').click()
      await page.locator('.react-flow__node').filter({ hasText: 'Orders DB' }).first().click()
      const properties = page.locator('#tab-properties')
      if (!(await properties.isVisible())) await button('Review panel').click()
      await properties.click()
      assert.equal(await pressAfterTyping('Replicas', '3', 'Reset'), '1')
      console.log(`Reset and Clear at ${viewport.width}px: the field takes the focus with its new value, on a connection and on a block.`)
    } finally {
      await page.close()
    }
  }
}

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
          await focusedAndShown()
          return tabs
        }
        if (tabs < limit) await press(tab)
      }
      assert.fail(`${width}px: could not reach ${label} in ${limit} Tab presses`)
    }
    /** The focused control is shown as focused, and nothing is drawn over it where a pointer would find it; where the bar
     * stands stuck at the top of the panel, the control's whole top edge is below the bar, not only its middle. */
    const focusedAndShown = () => page.waitForFunction(() => {
      const el = document.activeElement
      if (!el || el === document.body) return false
      const box = el.getBoundingClientRect()
      if (!(box.height > 0 && el.matches(':focus-visible') && el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)))) return false
      const bar = document.querySelector('#inspector-panel .review-return')
      if (!bar || bar.contains(el)) return true
      const stuck = bar.getBoundingClientRect().top <= document.querySelector('#inspector-panel').getBoundingClientRect().top + 1
      return !stuck || box.top >= bar.getBoundingClientRect().bottom - 0.5
    }, null, { timeout: 1500 })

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
      if (width < 600) {
        // The diagram is shown first on a phone, with the focus on the way to its questions.
        await page.locator('#review-trigger:focus').waitFor()
        await reach(button('See 9 questions'), 'See 9 questions', 0)
        await press('Enter')
        await page.locator('#tab-review:focus').waitFor()
        await reach(page.locator('.finding__main').first(), 'first question', 12)
      }

      const question = cardOf(page, 'What happens when the downstream hangs?', 'Notification service → Email provider')
      await page.locator('.finding__main:focus').waitFor()
      await reach(question.locator('.finding__main'), 'first question', 0)
      // The card that stands after the question, for the way back to land on once the change has cleared it.
      const order = await page.locator('.review [data-question]').evaluateAll((cards) => cards.map((item) => item.dataset.question))
      const after = order[order.indexOf(await question.getAttribute('data-question')) + 1]
      assert(after, 'no card stands after the question in the review')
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
      // pointer's. From the field it is the same two Tabs it always were: Clear, then the way back.
      const back = await reach(page.locator('[data-review-field]').getByRole('button', { name: /^Back to review/ }), 'return to review', 4)
      assert.equal(back, 2, `${width}px: the way back was ${back} Tabs from the field, not two`)
      // On down through the fields to the end of the panel, then back up the way a keyboard goes, across the top of the
      // panel where the bar stands: every control that comes back into view on the way is brought to the panel's top, and
      // must be shown there, not under the bar (WCAG 2.2 2.4.11). The walk ends on the bar's own button, the form's first stop.
      // Its last control is the end of the way down: one more Tab leaves the panel, and WebKit scrolls to a control only after it has the focus.
      const last = button('Delete connection')
      for (let tabs = 0; tabs < 40 && !(await last.evaluate(el => el === document.activeElement)); tabs++) await press(tab)
      assert(await last.evaluate(el => el === document.activeElement), `${width}px: Tab did not reach the panel's last control`)
      await focusedAndShown().catch(() => assert.fail(`${width}px: the panel's last control is off show`))
      let stops = 0
      for (; stops < 40; stops++) {
        await press('Shift+' + tab)
        await focusedAndShown().catch(() => assert.fail(`${width}px: the control ${stops + 1} Shift+Tabs back, on the way up across the panel's top, is under the bar or off show`))
        if (await page.locator('.review-return').getByRole('button', { name: 'Back to review', exact: true }).evaluate(el => el === document.activeElement)) break
      }
      assert(stops < 40, `${width}px: the way up across the panel's top never reached the bar's button`)
      await press('Enter')
      // The change cleared the question: the review says so, in the card that stood after it, and lands there with the focus.
      await page.waitForFunction((key) => document.activeElement?.closest('[data-question]')?.dataset.question === key, after)
      assert.equal(await question.count(), 0, 'the edited connection still has its timeout question')
      const said = page.locator('.review__account[role="status"]')
      assert.equal(await said.count(), 1, 'the review does not say what became of the question')
      assert.equal(
        await said.textContent(),
        "The question before this one is no longer asked: 'What happens when the downstream hangs?' · about Notification service → Email provider.",
      )
      // The next Tab goes on from the card landed on, to its own first control.
      await press(tab)
      await page.waitForFunction((key) => {
        const active = document.activeElement
        return active?.classList.contains('finding__why-toggle') && active.closest('[data-question]')?.dataset.question === key
      }, after)
      console.log(`Keyboard review at ${width}px: one Tab to skip navigation, direct focus on the first question and Timeout, ${back} Tabs back to Review, and ${stops} stops up across the panel's top, each shown. Back to review says the question is no longer asked and lands on the card after it.`)
    } finally {
      await page.close()
    }
  }
}
