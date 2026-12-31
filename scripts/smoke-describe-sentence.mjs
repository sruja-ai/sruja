import assert from 'node:assert/strict'
import { resumeIfLanded } from './smoke-landing.mjs'

const SENTENCE = 'A field worker visits a village, records blood pressure on a tablet, and the clinic doctor reviews the results the next day.'
/** Typed on the same line after the sentence, then paused over, as the second review did. */
const AFTER = [' The nurse', ' uses an Android tablet.']
/** Typed a key at a time, with a pause after its first full stop. */
const TYPED = 'A nurse opens the app. The doctor sees the results on a screen.'
/** A name that holds an article for a moment while it is typed. */
const NAME = 'Front of the app'
const OUTLINE = 'Department of Health of the Republic of the Philippines\n  Queue between the API and the worker\n    Node.js API'
const EXAMPLE = ['Load balancer', '  Orders API', '    Orders DB']
/** The example with lines added, the way the hint invites. */
const BUILT = [...EXAMPLE, '    Results cache', '  Clinic dashboard', 'Tablet app'].join('\n')
const HINT = 'One line reads like a sentence. Write one thing on each line.'
const KEPT = 'The example is in the box. Your own text is kept in this sheet until you put it back.'

/** Longer than the pause the sheet leaves after a key, so that what it says by then is what it has to say. */
const SETTLE = 1200

/** A laptop by keyboard and a phone by touch. */
const WAYS = [[1440, 900, 'keyboard'], [390, 844, 'touch']]

/**
 * A sentence typed into the outline is said to be one after a pause in typing, once and not again on each key or at
 * the next pause, with an example that one press puts in the box and one press takes back. Both texts keep their
 * words through all three tabs, and Draw it draws what is in the box. An outline of names is not said so.
 */
export async function checkDescribeSentence(browser, url) {
  for (const [width, height, way] of WAYS) {
    const touch = way === 'touch'
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, reducedMotion: 'reduce' })
    const page = await context.newPage()
    page.setDefaultTimeout(10000)
    const wrong = []
    page.on('pageerror', (error) => wrong.push(error.message))
    const act = (control) => (touch ? control.tap() : control.press('Enter'))
    const dialog = page.getByRole('dialog', { name: 'Describe your system' })
    const box = dialog.locator('textarea[name="outline"]')
    const button = (name) => dialog.getByRole('button', { name, exact: true })
    const tab = (name) => dialog.getByRole('tab', { name })
    const said = async () => {
      const lines = dialog.locator('[role="status"]')
      assert.equal(await lines.count(), 1, `${way} at ${width}×${height}: the sheet has ${await lines.count()} status lines, and should have one`)
      return lines.innerText()
    }
    const focusSays = () => page.evaluate(() => document.activeElement?.textContent?.trim() ?? '')
    const focusInside = () => dialog.evaluate((element) => element.contains(document.activeElement))
    // A control that can be used where it stands: inside the window, a finger's size where the pointer is one, and not covered.
    const reachable = (control) =>
      control.evaluate((element) => {
        const box = element.getBoundingClientRect()
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
        const least = matchMedia('(pointer: coarse)').matches ? 44 : 24
        return box.width >= least && box.height >= least && box.top >= 0 && box.bottom <= innerHeight && box.left >= 0 && box.right <= innerWidth &&
          hit !== null && element.contains(hit)
      })
    // From here on, count how many times the words of the status line changed.
    const watch = () =>
      dialog.evaluate((element) => {
        const status = element.querySelector('[role="status"]')
        window.__said = { was: status.textContent, changes: 0 }
        new MutationObserver(() => {
          if (status.textContent === window.__said.was) return
          window.__said = { was: status.textContent, changes: window.__said.changes + 1 }
        }).observe(status, { childList: true, characterData: true, subtree: true })
      })
    const changes = () => page.evaluate(() => window.__said.changes)
    const hinted = () => dialog.getByRole('status').filter({ hasText: HINT }).waitFor()
    // Brings the box to `text` a key at a time from what it holds, where `text` goes on from it; a phone has no keys, so its box is filled.
    let held = ''
    const typeTo = async (text) => {
      if (touch || !text.startsWith(held)) await box.fill(text)
      else await box.pressSequentially(text.slice(held.length))
      held = text
    }
    const at = `${way} at ${width}×${height}`
    try {
      await page.goto(url)
      // The words-to-diagram start waits under More ways to start, so the group opens first.
      await act(page.locator('.canvas-empty summary'))
      await act(page.getByRole('button', { name: 'Describe your system', exact: true }))
      await box.waitFor()
      assert.equal(await said(), '', `${at}: the sheet says something before a word is typed`)
      await box.fill(OUTLINE)
      await page.waitForTimeout(SETTLE)
      assert.equal(await said(), '', `${at}: an outline of long official names is said to hold a sentence`)
      assert.equal(await button('Use the example').count(), 0, `${at}: an outline of long official names offers the example`)

      await box.fill('')
      held = ''
      await watch()
      for (const part of ['Front of', 'Front of the a', NAME]) {
        await typeTo(part)
        await page.waitForTimeout(SETTLE)
        assert.equal(await said(), '', `${at}: “${part}” is said to hold a sentence`)
      }
      assert.equal(await changes(), 0, `${at}: the status line changed while a name was typed`)

      await box.fill('')
      held = ''
      await page.waitForTimeout(SETTLE)
      await watch()
      await typeTo('A nurse opens the app.')
      await page.waitForTimeout(SETTLE)
      assert.equal(await said(), '', `${at}: the hint came where the line did not yet read as a sentence`)
      await typeTo(TYPED)
      assert.equal(await said(), '', `${at}: the hint came before the pause after the last key`)
      await hinted()
      assert.equal(await changes(), 1, `${at}: the status line changed ${await changes()} times, and a screen reader would have heard each one`)
      await typeTo(`${TYPED} The nurse is told.`)
      await page.waitForTimeout(SETTLE)
      assert.equal(await said(), HINT, `${at}: the hint went while the line still read as a sentence`)
      assert.equal(await changes(), 1, `${at}: the hint was said again at the next pause`)

      await box.fill('')
      held = ''
      await page.waitForTimeout(SETTLE)
      await watch()
      await typeTo(SENTENCE)
      await hinted()
      // More on the same line after the finished sentence, a pause after each part: the hint stays, and is not said again.
      for (const [part, typed] of AFTER.map((part, index) => [part, SENTENCE + AFTER.slice(0, index + 1).join('')])) {
        await typeTo(typed)
        await page.waitForTimeout(SETTLE)
        assert.equal(await said(), HINT, `${at}: the hint went while the line still held its finished sentence, after “${part}”`)
      }
      assert.equal(await changes(), 1, `${at}: the status line changed ${await changes()} times, and a screen reader would have heard each one`)
      assert.deepEqual(await dialog.getByRole('list', { name: 'Example outline' }).getByRole('listitem').allInnerTexts(), ['Load balancer', '· Orders API', '· · Orders DB'], `${at}: the example is not three lines with their depth`)
      assert.equal(await reachable(button('Use the example')), true, `${at}: Use the example cannot be used where it stands`)
      await box.fill(SENTENCE)
      await act(button('Show types and connections'))
      assert.equal(await dialog.locator('select#describe-kind-0').getAttribute('aria-label'), `Kind of ${SENTENCE}`, `${at}: the sentence cannot be shown and drawn as it was typed`)

      // One press puts the example in the box. By keyboard the next Tab from the box lands on that press.
      await act(button('Use the example'))
      assert.equal(await box.inputValue(), EXAMPLE.join('\n'), `${at}: the example was not put in the box`)
      assert.equal(await said(), KEPT, `${at}: nothing says the typed text is kept`)
      assert.equal(await dialog.locator('select#describe-kind-0').count(), 0, `${at}: the types of the sentence are still shown for the example`)
      await box.fill(BUILT)
      await act(tab('Paste Mermaid'))
      assert.equal(await button('Put back your text').count(), 0, `${at}: the way back stands on the Paste Mermaid tab`)
      await act(tab('From deployed file'))
      await act(tab('Outline'))
      assert.equal(await box.inputValue(), BUILT, `${at}: a visit to the other tabs changed the outline built on the example`)
      await act(button('Put back your text'))
      assert.equal(await box.inputValue(), SENTENCE, `${at}: the typed text did not come back whole`)
      assert.equal(await said(), HINT, `${at}: the hint did not come back with the sentence`)
      await act(button('Use the example'))
      assert.equal(await box.inputValue(), BUILT, `${at}: the outline built on the example was lost`)
      await act(button('Put back your text'))
      assert.equal(await box.inputValue(), SENTENCE, `${at}: the typed text was lost on the way back`)

      // The focus stays in the sheet through every press, and by keyboard on the press whose words changed.
      for (const [from, to] of [['Use the example', 'Put back your text'], ['Put back your text', 'Use the example'], ['Use the example', 'Put back your text']]) {
        await act(button(from))
        assert.equal(await focusInside(), true, `${at}: the focus left the sheet when ${from} was pressed`)
        if (!touch) assert.equal(await focusSays(), to, `${at}: by keyboard the focus did not stay on the press, which now says ${to}`)
      }

      // Draw it draws what is in the box: here the outline built on the example, and not the sentence.
      await act(button('Show types and connections'))
      assert.equal(await dialog.locator('select#describe-kind-5').getAttribute('aria-label'), 'Kind of Tablet app', `${at}: the types shown are not those of the outline in the box`)
      await act(button('Draw it'))
      await dialog.waitFor({ state: 'hidden' })
      // What was drawn opens as the system overview on a phone (#932); the walk resumes it from there.
      await resumeIfLanded(page)
      assert.equal(await page.locator('.react-flow__node').count(), BUILT.split('\n').length, `${at}: what was drawn is not the outline that was in the box`)
      assert.deepEqual(wrong, [], `${at}: the page went wrong: ${wrong.join(' | ')}`)
    } finally {
      await context.close()
    }
  }
  await checkPressInsideThePause(browser, url)
  console.log('Describe your system: a sentence in the outline brings a hint said once, after a pause in typing, and it stays while more is typed after it; an example is one press in and one press back, with both texts kept through every tab; long official names bring no hint; a press made inside the pause lands. By keyboard at 1440 by 900, by touch at 390 by 844 and 320 by 568.')
}

/**
 * A press made inside the pause after typing lands, because nothing is read while a pointer is down: the hint does
 * not move the button under it. The sheet leaves no empty place for the hint.
 */
async function checkPressInsideThePause(browser, url) {
  const main = 'Show types and connections'
  for (const [width, height, way] of [[1440, 900, 'mouse'], [1440, 900, 'keyboard'], [390, 844, 'touch'], [320, 568, 'touch']]) {
    const touch = way === 'touch'
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, reducedMotion: 'reduce' })
    const page = await context.newPage()
    page.setDefaultTimeout(10000)
    const wrong = []
    page.on('pageerror', (error) => wrong.push(error.message))
    const open = async () => {
      await page.goto(url)
      // The words-to-diagram start waits under More ways to start, so the group opens first.
      const summary = page.locator('.canvas-empty summary')
      if (touch) await summary.tap()
      else await summary.click()
      const describe = page.getByRole('button', { name: 'Describe your system', exact: true })
      if (touch) {
        await describe.tap()
      } else {
        await describe.click()
      }
      const dialog = page.getByRole('dialog', { name: 'Describe your system' })
      await dialog.locator('textarea[name="outline"]').waitFor()
      return dialog
    }
    // The sentence from an empty box: a key at a time where there are keys.
    const type = async (box, text) => {
      await box.fill('')
      if (touch) await box.fill(text)
      else await box.pressSequentially(text)
    }
    // The press is made at once, inside the pause after typing. Where a pointer can be held, it is held past the pause and then let go.
    const press = async (control) => {
      if (way === 'mouse') {
        await control.hover()
        await page.mouse.down()
        await page.waitForTimeout(SETTLE)
        await page.mouse.up()
      } else if (touch) await control.tap()
      else await control.press('Enter')
    }
    const at = `${way} at ${width}×${height}`
    try {
      // Nothing stands empty between the box and its button where the hint will come.
      const first = await open()
      const room = await first.evaluate((element) => {
        const below = element.querySelector('textarea').getBoundingClientRect().bottom
        const main = [...element.querySelectorAll('button')].find((one) => one.textContent.trim() === 'Show types and connections')
        return Math.round(main.getBoundingClientRect().top - below)
      })
      assert(room >= 0 && room <= 12, `${at}: ${room} pixels stand empty between the box and its button`)

      // The sentence, then the button at once, held past the pause: the types are shown.
      const typed = await open()
      await type(typed.locator('textarea[name="outline"]'), SENTENCE)
      await press(typed.getByRole('button', { name: main, exact: true }))
      await typed.locator('select#describe-kind-0').waitFor()
      assert.equal(await typed.locator('select#describe-kind-0').getAttribute('aria-label'), `Kind of ${SENTENCE}`, `${at}: the press inside the pause did not land on ${main}`)

      // The sentence, then Close at once: the sheet closes.
      const closed = await open()
      await type(closed.locator('textarea[name="outline"]'), SENTENCE)
      await press(closed.getByRole('button', { name: 'Close', exact: true }))
      await closed.waitFor({ state: 'hidden' })

      // The hint is on show; the text is changed to an outline of names and the button is pressed at once: the press lands, and the hint goes.
      const changed = await open()
      const box = changed.locator('textarea[name="outline"]')
      await type(box, SENTENCE)
      await changed.getByRole('status').filter({ hasText: HINT }).waitFor()
      await box.fill(OUTLINE)
      await press(changed.getByRole('button', { name: main, exact: true }))
      await changed.locator('select#describe-kind-0').waitFor()
      assert.equal(await changed.locator('select#describe-kind-0').getAttribute('aria-label'), 'Kind of Department of Health of the Republic of the Philippines', `${at}: the press did not land after the edit that ended the sentence`)
      await page.waitForTimeout(SETTLE)
      assert.equal(await changed.getByRole('status').innerText(), '', `${at}: the hint stayed after the edit that ended the sentence`)

      // The hint is on show; the text is changed and Use the example is pressed at once: the example is put in the box.
      const used = await open()
      const own = used.locator('textarea[name="outline"]')
      await type(own, SENTENCE)
      await used.getByRole('status').filter({ hasText: HINT }).waitFor()
      await own.fill(OUTLINE)
      await press(used.getByRole('button', { name: 'Use the example', exact: true }))
      assert.equal(await own.inputValue(), EXAMPLE.join('\n'), `${at}: Use the example did not land after the edit that ended the sentence`)

      assert.deepEqual(wrong, [], `${at}: the page went wrong: ${wrong.join(' | ')}`)
    } finally {
      await context.close()
    }
  }
}
