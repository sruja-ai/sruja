import { libraryExample } from './smoke-landing.mjs'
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

/** Opens the order example with its review on show. A phone opens the example as its system overview (#932), resumes the drawing, and its button leads to the questions. */
export async function openExampleReview(page, activate) {
  await activate(await libraryExample(page, undefined, activate))
  if (page.viewportSize().width < 600) {
    await page.locator('.ovpage').waitFor()
    await activate(page.getByRole('button', { name: /Resume diagram/ }))
    await page.locator('.ovpage').waitFor({ state: 'detached' })
    await activate(page.getByRole('button', { name: 'See 9 questions', exact: true }))
  }
}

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
  const DATABASE = 'Orders API → Orders DB'
  const itemOf = (key) => `[data-question=${JSON.stringify(key)}]`
  // WebKit uses Option+Tab to include buttons when full keyboard access is off, as the keyboard walk presses it.
  const nextTab = browser.browserType().name() === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab'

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
    /** Brings the review back where a press on a phone put it away, to show what the card is about on the canvas. */
    const reviewBack = async (page) => {
      if (!(await page.locator('#inspector-panel').isVisible())) await activate(page.getByRole('button', { name: 'Review panel', exact: true }))
    }
    /** Follows `card` to the properties of what it is about: a press on the card picks that out, and its way opens them there. */
    const followCard = async (page, card) => {
      await activate(card.locator('.finding__main'))
      await reviewBack(page)
      await activate(card.locator('.finding__open'))
    }
    /**
     * Follows the Email provider call from the card asking of it, whether that card asks of several calls or of this one
     * alone. A card of several lists them once opened, and offers its way for the one picked out; a card of one offers its
     * way once pressed.
     */
    const followRow = async (page, card) => {
      const row = card.getByRole('button', { name: `Show ${EMAIL} on the canvas`, exact: true })
      const way = card.getByRole('button', { name: `Open the properties of ${EMAIL}`, exact: true })
      if ((await row.count()) === 0 && (await way.count()) === 0) await activate(card.locator('.finding__main'))
      if ((await way.count()) === 0) await activate(row)
      await reviewBack(page)
      await activate(way)
    }
    /** Opens the example as a first visit does, says which cards are open in the order they are read, lets `before` act on the review, then follows `card` to the properties. */
    const follow = async (page, card, before) => {
      await page.goto(url)
      await openExampleReview(page, activate)
      await card.waitFor()
      const order = await keysOf(page)
      await before?.(order)
      await followCard(page, card)
      return order
    }
    /** Clears the Email provider call's timeout from the High question about it, and comes back: asked gently now, of it and of the database's call, in one card. Says that card's key. */
    const toCombined = async (page) => {
      await page.goto(url)
      await openExampleReview(page, activate)
      const email = cardOf(page, HANGS, EMAIL)
      await email.waitFor()
      const firm = await email.getAttribute('data-question')
      await followCard(page, email)
      await timeoutField(page).fill('')
      await timeoutField(page).press('Enter')
      await back(page)
      const combined = await landedOn(page)
      assert(combined?.startsWith('core:core-no-timeout:warn:'), `the gentle question was not landed on: ${combined}`)
      return { firm, combined }
    }
    const back = async (page) => activate(page.locator('#inspector-panel .review-return').getByRole('button', { name: 'Back to review' }))
    /** Opens the put aside where it is shut. */
    const openAside = async (page) => {
      const show = page.getByRole('button', { name: /^Show \d+ put aside$/ })
      if ((await show.count()) > 0) await activate(show.first())
    }
    /** From the combined warning, which the way back landed on with its words: only the Email provider call is put aside, and the card goes on asking the other call. */
    const combinedThenEmailAside = async (page) => {
      const { combined } = await toCombined(page)
      assert.equal(await saidIn(page).count(), 1, "the words do not stand on the card that kept its key")
      const card = page.locator(itemOf(combined))
      if ((await card.getByRole('button', { name: `Show ${EMAIL} on the canvas`, exact: true }).count()) === 0) await activate(card.locator('.finding__main'))
      await activate(card.getByRole('button', { name: `Put the question about ${EMAIL} aside`, exact: true }))
      return combined
    }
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
    // The review was stopped here (round 1): a card asking of several calls keeps its key while one of them is asked in
    // another form. From that card the call is followed again, and set to wait for good: the focus goes to the card asking
    // the question followed, firmly now, and not to the card that kept its key for the other call.
    {
      const page = await open()
      try {
        const { firm, combined } = await toCombined(page)
        await followRow(page, page.locator(itemOf(combined)))
        await timeoutField(page).fill('0')
        await timeoutField(page).press('Enter')
        await back(page)
        assert.equal(await landedOn(page), firm, 'the focus did not go to the question asked in another form')
        assert.equal(await saidIn(page).count(), 1, 'the review does not say once what became of the question')
        assert.equal(await saidIn(page).textContent(), 'This question is asked in other words now.')
        assert(await markedWithWords(page, firm), 'the card asking the question followed is not marked, or does not carry the words')
        // The card that kept its key goes on asking the other call gently, and carries nothing.
        assert.equal(await page.locator(`${itemOf(combined)} .review__account`).count(), 0)
      } finally {
        await page.close()
      }
    }

    // From that card the call is given a timeout, while the other call's warning survives: the words stand in the card it
    // left, which goes on asking the question of the other call.
    {
      const page = await open()
      try {
        const { combined } = await toCombined(page)
        await followRow(page, page.locator(itemOf(combined)))
        await timeoutField(page).fill('1500')
        await timeoutField(page).press('Enter')
        await back(page)
        assert.equal(await landedOn(page), combined, 'the focus did not stay on the card that goes on asking the question')
        assert.equal(await page.locator(`${itemOf(combined)} .finding__target`).innerText(), DATABASE)
        assert.equal(await saidIn(page).textContent(), `No longer asked: '${HANGS}' · about ${EMAIL}.`)
        assert(await markedWithWords(page, combined), 'the card landed on is not marked, or does not carry the words')
      } finally {
        await page.close()
      }
    }

    // …and where that other warning was put aside first, the card is no question to consider: the way back goes to the
    // open card beside it, and the put aside stays shut.
    {
      const page = await open()
      try {
        const { combined } = await toCombined(page)
        const card = page.locator(itemOf(combined))
        if ((await card.getByRole('button', { name: `Show ${EMAIL} on the canvas`, exact: true }).count()) === 0) await activate(card.locator('.finding__main'))
        await activate(card.getByRole('button', { name: `Put the question about ${DATABASE} aside`, exact: true }))
        const order = await keysOf(page)
        const next = order[order.indexOf(combined) + 1]
        assert(next, 'no open card stands after the question')
        await followRow(page, card)
        await timeoutField(page).fill('1500')
        await timeoutField(page).press('Enter')
        await back(page)
        assert.equal(await landedOn(page), next, 'the focus did not go to the open card beside the question')
        assert.equal(await saidIn(page).textContent(), `The question before this one is no longer asked: '${HANGS}' · about ${EMAIL}.`)
        assert(!(await page.locator('#inspector-panel').innerText()).includes('Hide 1 put aside'), 'the put aside was opened for the way back')
      } finally {
        await page.close()
      }
    }

    // The review was stopped here (round 1): a changed question that joined Answered was focused, and nothing was said or
    // marked there. The database's warning is answered first; the call's timeout is cleared; it joins the answered card.
    {
      const page = await open()
      try {
        await page.goto(url)
        await openExampleReview(page, activate)
        const database = cardOf(page, HANGS, DATABASE)
        await activate(database.getByRole('button', { name: 'Answer with a comment', exact: true }))
        const answer = database.getByRole('textbox', { name: 'The answer', exact: true })
        await answer.fill('Left as it is for now.')
        await activate(database.getByRole('button', { name: 'Save answer', exact: true }))
        // Saved straight from the field: a tap in Firefox does not blur it first (#517).
        await page.locator('[data-section="answered"]').getByText('Left as it is for now.', { exact: true }).waitFor()
        const email = cardOf(page, HANGS, EMAIL)
        await followCard(page, email)
        await timeoutField(page).fill('')
        await timeoutField(page).press('Enter')
        await back(page)
        const landed = await landedOn(page)
        assert(landed?.startsWith('core:core-no-timeout:warn:'), `the question asked again was not landed on: ${landed}`)
        assert.equal(await page.locator(`[data-section="answered"] ${itemOf(landed)}`).count(), 1, 'the card landed on is not among the answered')
        assert.equal(await saidIn(page).count(), 1)
        assert.equal(await saidIn(page).textContent(), 'This question is asked in other words now.')
        assert(await markedWithWords(page, landed), 'the card landed on is not marked, or does not carry the words')
        // Its answer taken away: the card is an open question again, and the words go with it.
        await activate(page.locator(`${itemOf(landed)}`).getByRole('button', { name: 'Take the answer away', exact: true }))
        assert.equal(await saidIn(page).count(), 0, 'the words stayed once the card left the answered')
      } finally {
        await page.close()
      }
    }
    // The review was stopped here (round 2): the words and the mark stayed on after only the Email provider call was put
    // aside from the card, or after an undo, with the question asked elsewhere.
    // A phone has no Undo control, so the undo is walked where the toolbar has one.
    for (const action of touch ? ['put aside'] : ['put aside', 'undo']) {
      const page = await open()
      try {
        const combined = action === 'put aside'
          ? await combinedThenEmailAside(page)
          : (await (async () => { const { combined } = await toCombined(page); assert.equal(await saidIn(page).count(), 1, 'the words do not stand on the card that kept its key'); return combined })())
        if (action === 'undo') await activate(page.getByRole('button', { name: 'Undo', exact: true }))
        // Asked elsewhere now, while the other call's warning stays open as the card of the same key.
        assert.equal(await saidIn(page).count(), 0, `the words stayed after ${action}`)
        assert.equal(await page.locator('.finding.is-marked').count(), 0, `a card is still marked after ${action}`)
        const stillOpen = page.locator(`.review__group ${itemOf(combined)}`)
        assert.equal(await stillOpen.count(), 1, "the other call's warning is gone from the open questions")
        assert.equal(await stillOpen.locator('.finding__target').innerText(), DATABASE)
        if (action === 'undo') assert.equal(await cardOf(page, HANGS, EMAIL).count(), 1, 'the call is not asked firmly again')
      } finally {
        await page.close()
      }
    }

    // The review was stopped here (round 2): an unchanged return from the put aside lost its section, and the open card
    // of the same words took the focus.
    {
      const page = await open()
      try {
        const combined = await combinedThenEmailAside(page)
        await openAside(page)
        // The card among the put aside asks of the Email provider call: followed from there, and nothing changed.
        const asideCard = page.locator(`[data-section="aside"] ${itemOf(combined)}`)
        await activate(asideCard.locator('.finding__main'))
        await reviewBack(page)
        await openAside(page)
        await activate(asideCard.getByRole('button', { name: `Open the properties of ${EMAIL}`, exact: true }))
        await back(page)
        const inAside = (selector) => page.waitForFunction(([key, of]) => {
          const active = document.activeElement
          return active?.matches(of) && active.closest('[data-question]')?.dataset.question === key && active.closest('[data-section]')?.dataset.section === 'aside'
        }, [combined, selector])
        await inAside('.finding__main')
        assert.equal(await saidIn(page).count(), 0, 'something is said of a question still asked as it was')
        // The next Tab goes on from that card, there in the put aside.
        await page.keyboard.press(nextTab)
        await inAside('.finding__why-toggle')
      } finally {
        await page.close()
      }
    }
    console.log(`Review after a change at ${viewport.width}px: a cleared question is said to be no longer asked in the card after it, or before it where it was last, and the focus lands there; one asked in another form is landed on and said so; an unchanged one is landed on with no words.`)
  }
}
