import assert from 'node:assert/strict'

/**
 * The card of one question about one thing, known by its own words and by what it says it is about, and never by any text
 * in it: the way back says a question's words in the card it lands on (#509).
 */
export const cardOf = (page, question, about) =>
  page
    .locator('.finding')
    .filter({ has: page.locator('.finding__question', { hasText: question }) })
    .filter({ has: page.locator('.finding__target', { hasText: about }) })

/** The markup of a status in the review: what is said of the question the review left from. */
const saidIn = (page) => page.locator('.review__account[role="status"]')

/**
 * Coming back to the review after a change (#509). Where the change cleared the question the review left from, the review
 * says so in the card that stood after it and lands there; where it was the last open card, in the one before. Where the
 * same question is asked in another form, it lands on that card and says so; where nothing changed, it says nothing. A
 * pointer and touch take the bar at the top of the properties; the keyboard's own way back is the keyboard walk's.
 */
export async function checkReviewReturn(browser, url) {
  const HANGS = 'What happens when the downstream hangs?'
  const EMAIL = 'Notification service → Email provider'
  const INSTANCE = 'What happens when this instance dies?'
  const API = 'Orders API'
  const itemOf = (key) => `[data-question=${JSON.stringify(key)}]`

  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const touch = viewport.width < 600
    const activate = (locator) => (touch ? locator.tap() : locator.click())
    const timeoutField = (page) => page.getByRole('textbox', { name: 'Timeout (ms)', exact: true })
    const keysOf = (page) => page.locator('.review li.finding[data-question]').evaluateAll((cards) => cards.map((item) => item.dataset.question))
    /** The focus the way back leaves: in a card, or in the Review tab where nothing is left to land on. */
    const landedOn = (page) =>
      page.waitForFunction(() => document.activeElement?.matches('.finding__main') || document.activeElement?.id === 'tab-review').then(() =>
        page.evaluate(() => document.activeElement?.closest('[data-question]')?.dataset.question ?? null),
      )
    /** The card landed on is marked, and the words stand at its head. */
    const markedWithWords = (page, key) =>
      page.locator(itemOf(key)).evaluate((item) => item.matches('.finding.is-marked') && item.firstElementChild?.matches('.review__account[role="status"]'))
    /** Opens the example as a first visit does, says which cards are open in the order they are read, lets `before` act on the review, then follows `card` to the properties of what it is about. */
    const follow = async (page, card, before) => {
      await page.goto(url)
      await activate(page.getByRole('button', { name: 'Try a review', exact: true }))
      await card.waitFor()
      const order = await keysOf(page)
      await before?.(order)
      await activate(card.locator('.finding__main'))
      if (touch) await activate(page.getByRole('button', { name: 'Review panel', exact: true }))
      await activate(card.locator('.finding__open'))
      return order
    }
    const back = async (page) => activate(page.locator('#inspector-panel .review-return').getByRole('button', { name: 'Back to review' }))
    const open = async () => {
      const page = await browser.newPage({ viewport, hasTouch: touch, reducedMotion: 'reduce' })
      page.setDefaultTimeout(5000)
      return page
    }

    // The first card: with a timeout of 1500 the question is gone. The review says so, with what it was about, in the card
    // that stood after it, and lands there. Nothing is saved of it: a reload starts clean.
    {
      const page = await open()
      try {
        const email = cardOf(page, HANGS, EMAIL)
        const order = await follow(page, email)
        const after = order[1]
        assert(after, 'no card stands after the question in the review')
        await timeoutField(page).fill('1500')
        // The field keeps a draft until it is left: Enter commits the edit before the way back is taken.
        await timeoutField(page).press('Enter')
        await back(page)
        assert.equal(await landedOn(page), after, 'the focus did not land on the card that stood after the question')
        assert.equal(await email.count(), 0, 'the edited connection still has its timeout question')
        assert.equal(await saidIn(page).count(), 1, 'the review does not say once what became of the question')
        assert.equal(await saidIn(page).textContent(), `The question before this one is no longer asked: '${HANGS}' · about ${EMAIL}.`)
        assert(await markedWithWords(page, after), 'the card landed on is not marked, or the words do not stand at its head')
        // The top of that card, where the words are, is on show in the review.
        const shown = await page.locator(itemOf(after)).boundingBox()
        const panel = await page.locator('#inspector-panel').boundingBox()
        assert(shown && panel && shown.y >= panel.y - 0.5 && shown.y <= panel.y + panel.height - 24, 'the words are not on show in the review')

        await page.reload()
        await page.locator('.react-flow__node').first().waitFor()
        const tab = page.locator('#tab-review')
        if (!(await tab.isVisible())) await activate(page.getByRole('button', { name: 'Review panel', exact: true }))
        await activate(tab)
        await page.locator('.finding').first().waitFor()
        assert.equal(await saidIn(page).count(), 0, 'what was said of the question came back after a reload')
        assert.equal(await page.locator('.finding.is-marked').count(), 0, 'a card is still marked after a reload')
      } finally {
        await page.close()
      }
    }

    // The last open card: the ones after it were put aside. With a second instance the question is gone, and the review
    // lands on the card that stood before it, saying so there.
    {
      const page = await open()
      try {
        const instance = cardOf(page, INSTANCE, API)
        let at = -1
        const order = await follow(page, instance, async (order) => {
          at = order.indexOf(await instance.getAttribute('data-question'))
          assert(at > 0 && at < order.length - 1, 'the instance question is not a card with others on both sides')
          for (const key of order.slice(at + 1)) {
            await activate(page.locator(itemOf(key)).getByRole('button', { name: /^Put (this question|these \d+ questions) aside$/ }))
          }
          assert.equal((await keysOf(page)).length, at + 1, 'the cards after the question were not all put aside')
        })
        const instances = page.locator('[data-review-field]').getByLabel(/^Instances/).first()
        await instances.fill('2')
        await instances.press('Enter')
        await back(page)
        assert.equal(await instance.count(), 0, 'the service with two instances still has its single-instance question')
        assert.equal(await landedOn(page), order[at - 1], 'the focus did not land on the card that stood before the question')
        assert.equal(await saidIn(page).textContent(), `The question after this one is no longer asked: '${INSTANCE}' · about ${API}.`)
        assert(await markedWithWords(page, order[at - 1]), 'the card landed on is not marked, or the words do not stand at its head')
      } finally {
        await page.close()
      }
    }

    // The same question in another form: with no timeout chosen at all, the call is asked about gently still. The review
    // lands on the card that asks it now, says so, and does not say the question is gone.
    {
      const page = await open()
      try {
        const email = cardOf(page, HANGS, EMAIL)
        await follow(page, email)
        await timeoutField(page).fill('')
        await timeoutField(page).press('Enter')
        await back(page)
        const landed = await landedOn(page)
        assert(landed?.startsWith('core:core-no-timeout:warn:'), `the focus did not land on the question asked in another form: ${landed}`)
        assert.equal(await saidIn(page).count(), 1, 'the review does not say the question is asked in other words')
        assert.equal(await saidIn(page).textContent(), 'This question is asked in other words now.')
        assert(!(await page.locator('#inspector-panel').innerText()).includes('no longer asked'), 'the review says a question still asked is gone')
        assert(await markedWithWords(page, landed), 'the card landed on is not marked, or the words do not stand at its head')
      } finally {
        await page.close()
      }
    }

    // Nothing changed: the review lands on the same card and says nothing.
    {
      const page = await open()
      try {
        const email = cardOf(page, HANGS, EMAIL)
        await follow(page, email)
        await back(page)
        await email.locator('.finding__main:focus').waitFor()
        assert.equal(await saidIn(page).count(), 0, 'the review says something of a question that is still asked as it was')
        assert.equal(await page.locator('.finding.is-marked').count(), 0, 'a card is marked though nothing was said')
      } finally {
        await page.close()
      }
    }
    console.log(`Review after a change at ${viewport.width}px: a cleared question is said to be no longer asked in the card after it, or before it where it was last, and the focus lands there; one asked in another form is landed on and said so; an unchanged one is landed on with no words.`)
  }
}
