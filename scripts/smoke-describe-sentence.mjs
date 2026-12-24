import assert from 'node:assert/strict'

const SENTENCE = 'A field worker visits a village, records blood pressure on a tablet, and the clinic doctor reviews the results the next day.'
/** Enough of the sentence for the line to read as one, with the rest still to type. */
const TOLD = 'A field worker visits a village, records blood pressure on a tablet, and the'
const OUTLINE = 'European Centre for Disease Prevention and Control\n  Node.js API\n    Orders DB'
const EXAMPLE = ['Load balancer', '  Orders API', '    Orders DB']
const HINT = 'A line of this reads as a sentence. An outline names one thing a line.'
const KEPT = 'The example is in the box. Your text is kept until you put it back.'

/** A laptop by keyboard and a phone by touch. */
const WAYS = [[1440, 900, 'keyboard'], [390, 844, 'touch']]

/**
 * A sentence typed into the outline is said to be one, once and not again on each key, with an example that one
 * press puts in the box and one press takes back, also after a visit to Paste Mermaid. An outline of names is not
 * said so, and what was typed can still be drawn.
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
    const said = async () => {
      const lines = dialog.locator('[role="status"]')
      assert.equal(await lines.count(), 1, `${way} at ${width}×${height}: the sheet has ${await lines.count()} status lines, and should have one`)
      return lines.innerText()
    }
    const focusSays = () => page.evaluate(() => document.activeElement?.textContent?.trim() ?? '')
    // A control that can be used where it stands: inside the window, a finger's size where the pointer is one, and not covered.
    const reachable = (control) =>
      control.evaluate((element) => {
        const box = element.getBoundingClientRect()
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
        const least = matchMedia('(pointer: coarse)').matches ? 44 : 24
        return box.width >= least && box.height >= least && box.top >= 0 && box.bottom <= innerHeight && box.left >= 0 && box.right <= innerWidth &&
          hit !== null && element.contains(hit)
      })
    // How many times the words of the status line changed since the watch began.
    const changes = () => page.evaluate(() => window.__said.changes)
    const at = `${way} at ${width}×${height}`
    try {
      await page.goto(url)
      await act(page.locator('.canvas-empty summary'))
      await act(page.getByRole('button', { name: 'Describe your system', exact: true }))
      await box.waitFor()
      assert.equal(await said(), '', `${at}: the sheet says something before a word is typed`)
      await box.fill(OUTLINE)
      assert.equal(await said(), '', `${at}: an outline with a long name is said to hold a sentence`)
      assert.equal(await button('Use the example').count(), 0, `${at}: an outline with a long name offers the example`)

      await box.fill('')
      await dialog.evaluate((element) => {
        const status = element.querySelector('[role="status"]')
        window.__said = { was: status.textContent, changes: 0 }
        new MutationObserver(() => {
          if (status.textContent === window.__said.was) return
          window.__said = { was: status.textContent, changes: window.__said.changes + 1 }
        }).observe(status, { childList: true, characterData: true, subtree: true })
      })
      if (touch) {
        await box.fill(SENTENCE)
      } else {
        await box.pressSequentially(TOLD)
        assert.equal(await said(), HINT, `${at}: the hint did not come while the sentence was still being typed`)
        assert.equal(await changes(), 1, `${at}: the status line changed ${await changes()} times before the line read as a sentence`)
        await box.pressSequentially(SENTENCE.slice(TOLD.length))
      }
      assert.equal(await said(), HINT, `${at}: the sentence did not bring the hint`)
      assert.equal(await changes(), 1, `${at}: the status line changed ${await changes()} times, and a screen reader would have heard each one`)
      assert.deepEqual(await dialog.getByRole('list', { name: 'Example outline' }).getByRole('listitem').allInnerTexts(), ['Load balancer', '· Orders API', '· · Orders DB'], `${at}: the example is not three lines with their depth`)
      assert.equal(await reachable(button('Use the example')), true, `${at}: Use the example cannot be used where it stands`)
      assert.equal(await button('Show types and connections').isEnabled(), true, `${at}: the sentence cannot be drawn as it was typed`)

      // One press puts the example in the box. By keyboard the next Tab from the box lands on that press.
      if (!touch) {
        await box.press('Tab')
        assert.equal(await focusSays(), 'Use the example', `${at}: Tab from the box did not land on Use the example`)
      }
      await act(button('Use the example'))
      assert.equal(await box.inputValue(), EXAMPLE.join('\n'), `${at}: the example was not put in the box`)
      assert.equal(await said(), KEPT, `${at}: nothing says the typed text is kept`)
      assert.equal(await button('Use the example').count(), 0, `${at}: the example is still offered while it is in the box`)
      if (!touch) assert.equal(await focusSays(), 'Put back your text', `${at}: the focus left the press when its words changed`)

      await act(dialog.getByRole('tab', { name: 'Paste Mermaid' }))
      assert.equal(await button('Put back your text').count(), 0, `${at}: the way back stands on the Paste Mermaid tab`)
      await act(dialog.getByRole('tab', { name: 'Outline' }))
      assert.equal(await box.inputValue(), EXAMPLE.join('\n'), `${at}: a visit to Paste Mermaid changed the outline`)
      await act(button('Put back your text'))
      assert.equal(await box.inputValue(), SENTENCE, `${at}: the typed text did not come back whole`)
      assert.equal(await said(), HINT, `${at}: the hint did not come back with the sentence`)
      assert.equal(await button('Use the example').count(), 1, `${at}: the example is not offered again`)

      await act(button('Show types and connections'))
      assert.equal(await dialog.locator('select#describe-kind-0').getAttribute('aria-label'), `Kind of ${SENTENCE}`, `${at}: the sentence is not one block of its own`)
      await act(button('Draw it'))
      await dialog.waitFor({ state: 'hidden' })
      await page.locator('.react-flow__node').first().waitFor()
      assert.equal(await page.locator('.react-flow__node').count(), 1, `${at}: the sentence drew as more than one block`)
      assert.deepEqual(wrong, [], `${at}: the page went wrong: ${wrong.join(' | ')}`)
    } finally {
      await context.close()
    }
  }
  console.log('Describe your system: a sentence in the outline brings a hint said once, and an example one press puts in and one press takes back, by keyboard at 1440 by 900 and by touch at 390 by 844; a long name brings no hint, and the sentence still draws.')
}
