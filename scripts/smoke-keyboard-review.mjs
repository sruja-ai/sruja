import assert from 'node:assert/strict'
import { checkStartHere } from './smoke-start-here.mjs'
import { checkAnswerDraft } from './smoke-answer-draft.mjs'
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
      await properties.waitFor()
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
      // The first action is always enabled; the sample's button waits for the bundled samples, and the walk tabs on to it.
      await page.locator('.canvas-empty__actions button:first-child:enabled').waitFor()
      await page.locator('.canvas-empty__sample-actions button:not([disabled])').last().waitFor()
      await button('Take the walkthrough').waitFor()
      await press(tab)
      await reach(button('Skip to canvas'), 'skip navigation', 0)
      await press('Enter')
      await page.locator('#empty-add-block:focus').waitFor()
      await reach(page.locator('#empty-add-block'), 'Add a block', 0)
      await press('Enter')
      await page.locator('#quick-add-name:focus').waitFor()
      await press('Escape')
      await page.locator('#empty-add-block:focus').waitFor()
      // Starting a diagram of your own puts the walkthrough's offer away for good, so its button leaves the sample route,
      // and the caption above the unguided sample no longer promises a guided one.
      assert.equal(await button('Take the walkthrough').count(), 0)
      const caption = await page.locator('.canvas-empty__sample-caption').innerText()
      assert(!caption.includes('New to Sruja?'), `${width}px: the caption still offers the walkthrough: ${caption}`)
      assert(caption.includes('Orders example'), `${width}px: the caption no longer names the sample: ${caption}`)
      const start = page.locator('.canvas-empty')
      const route = [
        [page.locator('#empty-add-block'), 'Add a block'],
        [button('Describe your system'), 'Describe your system'],
        [page.locator('#empty-import'), 'Import existing system'],
        [start.getByRole('button', { name: 'Drawing chat', exact: true }), 'Drawing chat'],
        [start.getByRole('link', { name: /Check architecture/ }), 'Check architecture'],
        [button('Orders example'), 'Orders example'],
      ]
      for (const backwards of [false, true, false]) {
        const stops = backwards ? route.slice(0, -1).reverse() : route.slice(1)
        for (const [control, label] of stops) {
          await press(backwards ? 'Shift+' + tab : tab)
          await reach(control, label, 0)
        }
      }
      await press('Enter')
      if (width < 600) {
        // The overview is shown first on a phone (#932), and its page takes the focus; the drawing is one switch away.
        await page.locator('.ovpage').waitFor()
        await press('Escape')
        await page.locator('.ovpage').waitFor({ state: 'detached' })
        await page.locator('#topbar-overview:focus').waitFor()
        await button('See 9 questions').waitFor()
        await reach(button('Review panel'), 'Review panel', 1)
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
      // From the card's button: the way into the why, Answer, Put aside and Copy context, then the link. The two actions are stops now that they are on show at rest.
      await reach(question.locator('.finding__open'), 'properties link', 5)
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
      const last = page.locator('#inspector-panel').getByRole('button', { name: 'Delete connection', exact: true })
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
  await checkBlockerJump(browser, url)
  await checkConfirmationJump(browser, url)
  await checkStartHere(browser, url)
  await checkAnswerDraft(browser, url)
}

/** Build a saved diagram with a high advisory, a consider advisory, and one lower-severity CI blocker. */
function blockerJumpSaved(dismissed = []) {
  const savedAt = 1_760_000_000_000
  const kept = new Date(savedAt).toISOString()
  const model = {
    version: 1,
    nodes: [
      { id: 'gw', type: 'load-balancer', name: 'Gateway', props: {} },
      { id: 'checkout', type: 'service', name: 'Checkout', props: { instances: 1 } },
      { id: 'jobs', type: 'queue', name: 'Jobs', props: { consumers: 2 } },
      { id: 'worker', type: 'service', name: 'Worker', props: { instances: 2, stateless: true, autoscaling: true } },
      { id: 'orders', type: 'service', name: 'Orders', props: { instances: 2, stateless: true, autoscaling: true } },
      { id: 'payments', type: 'service', name: 'Payments', props: { instances: 2, stateless: true, autoscaling: true } },
    ],
    edges: [
      { id: 'e0', from: 'gw', to: 'checkout', props: { call: 'sync', timeoutMs: 20000 } },
      { id: 'e1', from: 'checkout', to: 'jobs', props: { interaction: 'sends', timeoutMs: 500 } },
      { id: 'e2', from: 'jobs', to: 'worker', props: { interaction: 'takes', timeoutMs: 500 } },
      { id: 'e3', from: 'checkout', to: 'orders', props: { call: 'sync', retries: 2, timeoutMs: 4000, idempotent: true, circuitBreaker: true } },
      { id: 'e4', from: 'orders', to: 'payments', props: { call: 'sync', retries: 2, timeoutMs: 1000, idempotent: true, circuitBreaker: true } },
    ],
    layout: {
      gw: { x: 40, y: 100, w: 195, h: 78 },
      checkout: { x: 300, y: 100, w: 195, h: 78 },
      jobs: { x: 560, y: 240, w: 195, h: 78 },
      worker: { x: 820, y: 240, w: 195, h: 78 },
      orders: { x: 560, y: 60, w: 195, h: 78 },
      payments: { x: 820, y: 60, w: 195, h: 78 },
    },
    dismissed,
    packs: [{ id: 'core', version: '1.0.0' }],
  }
  return {
    version: 3,
    open: 'blocker-jump',
    prefs: {},
    diagrams: [{ id: 'blocker-jump', name: 'Checkout flow', model, viewport: { x: -10, y: -10, zoom: 1 }, savedAt, systemId: 'blocker-jump', parent: null }],
    systems: { 'blocker-jump': { id: 'blocker-jump', name: 'Checkout flow', rootDiagramId: 'blocker-jump', createdAt: kept, updatedAt: kept } },
    lastOpenedSystemId: 'blocker-jump',
  }
}

/** Verify jumping from the CI blocker count by keyboard and touch, including when the blocker is put aside. */
export async function checkBlockerJump(browser, url) {
  const isFirefox = browser.browserType().name() === 'firefox'
  const cases = [
    { width: 1440, height: 900, touch: false, dismissed: [], label: 'desktop open blocker' },
    { width: 1440, height: 900, touch: false, dismissed: ['core-retry-amplification:e4'], label: 'desktop put-aside blocker' },
    { width: 375, height: 812, touch: true, dismissed: [], label: 'phone touch open blocker' },
    { width: 375, height: 812, touch: true, dismissed: ['core-retry-amplification:e4'], label: 'phone touch put-aside blocker' },
  ]
  for (const run of cases) {
    const context = await browser.newContext({
      viewport: { width: run.width, height: run.height },
      hasTouch: run.touch,
      ...(run.touch && !isFirefox ? { isMobile: true } : {}),
      reducedMotion: 'reduce',
    })
    const page = await context.newPage()
    page.setDefaultTimeout(5000)
    await page.addInitScript(
      ([saved]) => {
        localStorage.setItem('sruja', saved)
        localStorage.setItem('sruja:tips', 'put away')
      },
      [JSON.stringify(blockerJumpSaved(run.dismissed))],
    )
    const activate = async (locator) => {
      if (run.touch) await locator.tap()
      else {
        await locator.focus()
        assert.equal(await locator.evaluate((el) => el === document.activeElement), true, `${run.label}: control did not take focus`)
        await page.keyboard.press('Enter')
      }
    }
    try {
      await page.goto(url)
      if (run.touch) {
        const panel = page.locator('#inspector-panel')
        if (!(await panel.isVisible().catch(() => false))) {
          await page.getByRole('button', { name: /Review/ }).first().tap()
        }
      }
      if (!run.touch) await activate(page.locator('#review-trigger'))
      const reviewTab = page.getByRole('tab', { name: /Review/ })
      if ((await reviewTab.getAttribute('aria-selected')) !== 'true') await activate(reviewTab)

      // Switch to Design only view (when open blocker is tested, confirm the high advisory is grouped separately
      // and the blocker stays visible, then verify the chosen view survives fixing and returning).
      const viewGroup = page.getByRole('radiogroup', { name: 'Review view' })
      await viewGroup.waitFor()
      const conceptualRadio = viewGroup.getByRole('radio', { name: 'Design only' })
      await activate(conceptualRadio)
      assert.equal(await conceptualRadio.getAttribute('aria-checked'), 'true', `${run.label}: Design only view not active`)

      const blockerButton = page.locator('.review__blocker-jump')
      await blockerButton.waitFor()
      assert.equal((await blockerButton.innerText()).trim(), 'Show 1 CI blocker', `${run.label}: wrong button text`)
      const ariaLabel = await blockerButton.getAttribute('aria-label')
      assert.match(ariaLabel ?? '', /^Show 1 CI blocker: Orders → Payments/, `${run.label}: missing target in aria-label: ${ariaLabel}`)
      if (run.dismissed.length > 0) {
        assert.match(ariaLabel ?? '', /\(put aside\)/, `${run.label}: missing put-aside note in aria-label: ${ariaLabel}`)
      }
      assert.match(ariaLabel ?? '', /9 times\./, `${run.label}: missing reason in aria-label: ${ariaLabel}`)

      // Ensure the button is visible, large enough, inside the viewport, and not obscured.
      const metrics = await blockerButton.evaluate((el) => {
        const box = el.getBoundingClientRect()
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
        const panel = document.getElementById('inspector-panel')
        return {
          width: box.width,
          height: box.height,
          left: box.left,
          right: box.right,
          inWindow: box.left >= 0 && box.right <= window.innerWidth + 0.5 && box.top >= 0 && box.bottom <= window.innerHeight + 0.5,
          reachable: hit !== null && (hit === el || el.contains(hit)),
          overflow: panel ? Math.max(0, panel.scrollWidth - panel.clientWidth) : 0,
        }
      })
      const minSize = run.touch ? 43.5 : 23.5
      assert(metrics.height >= minSize && metrics.width >= minSize, `${run.label}: blocker button too small: ${metrics.width}x${metrics.height}`)
      assert(metrics.inWindow && metrics.reachable, `${run.label}: blocker button not reachable: ${JSON.stringify(metrics)}`)
      assert.equal(metrics.overflow, 0, `${run.label}: inspector panel overflows horizontally`)

      await activate(blockerButton)
      if (run.dismissed.length > 0) {
        await page.getByRole('button', { name: 'Hide 1 put aside', exact: true }).waitFor()
      }
      const blockerCard = cardOf(page, 'What happens when retries stack on retries?', 'Orders → Payments')
      await blockerCard.waitFor()
      await page.waitForFunction(() => {
        const active = document.activeElement
        return active?.classList.contains('finding__main') && active.closest('.finding')?.textContent?.includes('What happens when retries stack on retries?')
      })
      assert(await blockerCard.evaluate((el) => el.classList.contains('is-marked')), `${run.label}: blocker card is not marked`)
      await blockerCard.locator('.finding__why').waitFor()
      assert.equal(await blockerCard.locator('.finding__kind').innerText(), 'Rule broken · blocks checks')
      assert.equal(await blockerCard.locator('.finding__kind-detail').innerText(), 'Blocks CI · invariant · violated')
      const propsButton = blockerCard.getByRole('button', { name: 'Open the properties of Orders → Payments', exact: true })
      await propsButton.waitFor()

      // Follow route to Retries property, fix it, and return to the same review view.
      await activate(propsButton)
      const retries = page.getByRole('textbox', { name: 'Retries', exact: true })
      await retries.waitFor()
      if (!run.dismissed.length) {
        const explore = page.getByRole('button', { name: 'Explore a slow response' })
        await activate(explore)
        const scenario = page.getByRole('dialog', { name: 'Slow response scenario' })
        await scenario.getByText('3 attempts × 1 s').waitFor()
        await scenario.getByText('With zero retries, 1 attempt takes 1 s.').waitFor()
        await activate(scenario.getByRole('button', { name: 'Next', exact: true }))
        await scenario.getByText('Attempt 2 of 3 · 2 s elapsed').waitFor()
        await activate(scenario.getByRole('button', { name: 'Play', exact: true }))
        await activate(scenario.getByRole('button', { name: 'Pause' }))
        await scenario.getByText('Attempt 2 of 3 · 2 s elapsed').waitFor()
        await activate(scenario.getByRole('button', { name: 'Next', exact: true }))
        await scenario.getByRole('button', { name: 'Replay' }).waitFor()
        const deadline = scenario.getByRole('textbox', { name: /end-to-end deadline/ })
        await deadline.fill('1500')
        await scenario.getByText('1500 ms with deadline').waitFor()
        await scenario.getByText('3 attempts × 1 s = 3 s before cancellation').waitFor()
        await scenario.getByText('1500 ms elapsed', { exact: true }).waitFor()
        assert.equal(await scenario.getByRole('listitem').count(), 2)
        await scenario.getByText('With zero retries, 1 attempt takes 1 s.').waitFor()
        await deadline.fill('0')
        await scenario.getByText(/0 attempts start/).waitFor()
        assert.equal(await scenario.getByRole('listitem').count(), 0)
        await deadline.fill('unknown')
        await scenario.getByRole('alert').waitFor()
        await deadline.fill('')
        await activate(scenario.locator('summary').filter({ hasText: 'Possible callers' }))
        await scenario.getByText(/Checkout → Orders · 3 × 4 s = 12 s/).waitFor()
        await deadline.fill('500')
        await scenario.getByText('With zero retries, 1 attempt takes 500 ms.').waitFor()
        if (run.touch) await activate(scenario.getByRole('button', { name: 'Close' }))
        else await page.keyboard.press('Escape')
        await scenario.waitFor({ state: 'detached' })
        assert.equal(await retries.inputValue(), '2')
      }
      await retries.fill('0')
      await retries.press('Enter')
      if (!run.dismissed.length) {
        await activate(page.getByRole('button', { name: 'Explore a slow response' }))
        const scenario = page.getByRole('dialog', { name: 'Slow response scenario' })
        assert.equal(await scenario.getByRole('textbox', { name: /end-to-end deadline/ }).inputValue(), '')
        await scenario.getByText('1 attempt × 1 s').waitFor()
        await scenario.getByText('With three retries, 4 attempts take 4 s.').waitFor()
        await activate(scenario.getByRole('button', { name: 'Close' }))
        await scenario.waitFor({ state: 'detached' })
        assert.equal(await retries.inputValue(), '0')
      }
      const backButton = page.locator('#inspector-panel .review-return').getByRole('button', { name: 'Back to review' })
      await activate(backButton)

      await viewGroup.waitFor()
      assert.equal(await conceptualRadio.getAttribute('aria-checked'), 'true', `${run.label}: Design only view was not preserved on return`)
      const statusText = (await page.locator('#inspector-panel [role="status"]').first().innerText()).replace(/\s+/g, ' ').trim()
      assert.match(statusText, /No blockers in this diagram’s checks/, `${run.label}: gate clear not announced: ${statusText}`)
      assert.equal(await page.locator('.review__blocker-jump').count(), 0, `${run.label}: blocker button still present after fixing`)
      assert.equal(await cardOf(page, 'What happens to a message that keeps failing?', 'Jobs').count(), 1, `${run.label}: advisory queue card disappeared`)
      assert.match(statusText, /1 about running it, grouped below/, `${run.label}: high advisory deployment count missing`)
      console.log(`Blocker jump (${run.label}): reached blocker, opened properties, fixed retries, returned to Design only view with No blockers in this diagram’s checks and advisories intact.`)
    } finally {
      await context.close()
    }
  }
}

/** One proven retry violation and a timeout inferred from a source. Both need attention. */
export async function checkConfirmationJump(browser, url) {
  for (const width of [1440, 390]) {
    const phone = width === 390
    const page = await browser.newPage({ viewport: { width, height: phone ? 844 : 900 }, hasTouch: phone, reducedMotion: 'reduce' })
    page.setDefaultTimeout(10000)
    try {
      const saved = blockerJumpSaved()
      const call = saved.diagrams[0].model.edges.find(edge => edge.id === 'e4')
      call.props.timeoutMs = 6000
      call.evidence = { timeoutMs: { origin: 'inferred' } }
      await page.addInitScript(data => {
        localStorage.setItem('sruja', data)
        localStorage.setItem('sruja:tips', 'put away')
      }, JSON.stringify(saved))
      await page.goto(url)
      const activate = button => phone ? button.tap() : button.press('Enter')
      await activate(page.locator('.lens-switch').getByRole('button', { name: 'Questions', exact: true }))
      const confirm = page.locator('.review__confirm-jump')
      const proven = page.locator('.review__blocker-jump')
      await confirm.waitFor()
      assert.match(await confirm.getAttribute('aria-label'), /^Show 2 unverified checks\. First: Orders → Payments/)
      assert.notEqual(await confirm.evaluate(el => getComputedStyle(el).color), await proven.evaluate(el => getComputedStyle(el).color))
      if (phone) assert((await confirm.boundingBox()).height >= 44)
      const visited = []
      for (const outcome of ['unverified', 'violated', 'unverified', 'unverified']) {
        await activate(outcome === 'violated' ? proven : confirm)
        const card = page.locator('[data-question*=":invariant:' + outcome + ':"]:has(.finding__main:focus)')
        await card.waitFor()
        if (outcome === 'unverified') visited.push(await card.getAttribute('data-question'))
      }
      assert.notEqual(visited[0], visited[1])
      assert.equal(visited[0], visited[2])
      console.log(width, 'Reached the unverified and proven checks independently')
    } finally {
      await page.close()
    }
  }
}
