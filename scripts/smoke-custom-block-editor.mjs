import assert from 'node:assert/strict'

/*
 * The form a block type is written in, against the window (#648): saving and leaving are on show from the start, Shape is
 * found without going past every icon, nothing that takes the focus is under the actions, and every colour and every icon
 * can be chosen with the arrow keys.
 */

/** Doubles every size of type the interface is set in, as a browser that enlarges only the text does. */
const doubleText = (page) =>
  page.evaluate(() => {
    const root = getComputedStyle(document.documentElement)
    for (const step of ['xs', 's', 'm', 'l', 'xl', '2xl', '3xl']) document.documentElement.style.setProperty(`--text-${step}`, `${parseFloat(root.getPropertyValue(`--text-${step}`)) * 2}px`)
  })

/** What is wrong with how an element is shown: outside the window, outside a part that scrolls, or with something over it. Null when it is on show. */
const hidden = (locator) =>
  locator.evaluate((one) => {
    const box = one.getBoundingClientRect()
    const name = `${one.id || one.textContent.trim()} at ${Math.round(box.top)} to ${Math.round(box.bottom)}`
    if (box.top < 0 || box.bottom > window.innerHeight) return `${name} is outside the window`
    for (let parent = one.parentElement; parent; parent = parent.parentElement) {
      if (getComputedStyle(parent).overflowY === 'visible') continue
      const room = parent.getBoundingClientRect()
      if (box.top < room.top - 0.5 || box.bottom > room.bottom + 0.5) return `${name} is outside ${parent.className}, ${Math.round(room.top)} to ${Math.round(room.bottom)}`
    }
    const over = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
    return over && (one.contains(over) || over.contains(one)) ? null : `${name} is under ${over?.className}`
  })

/** What is still wrong with how an element is shown after a moment: WebKit scrolls to a control only after it has the focus. */
async function stillHidden(page, locator) {
  for (let waited = 0; ; waited += 50) {
    const wrong = await hidden(await locator())
    if (wrong === null || waited >= 1000) return wrong
    await page.waitForTimeout(50)
  }
}

/** The control with the focus as a person sees it: for a radio, the tile it stands under. */
const focusedControl = async (page) =>
  (await page.evaluateHandle(() => document.activeElement.closest('.custom-block-choice')?.querySelector('.custom-block-choice__tile') ?? document.activeElement)).asElement()

export async function checkCustomBlockEditor(browser, url) {
  const tab = browser.browserType().name() === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab'
  await Promise.all([[1440, 900], [1280, 800], [390, 844]].map(async ([width, height]) => {
    const phone = width === 390
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: phone, reducedMotion: 'reduce' })
    const page = await context.newPage()
    page.setDefaultTimeout(10_000)
    const press = (control) => (phone ? control.tap() : control.click())
    const button = (name) => page.getByRole('button', { name, exact: true })
    try {
      await page.goto(url)
      await page.locator('#empty-add-block').waitFor()
      if (phone && (await button('Undo').count()) === 0) {
        await press(button('More'))
        await press(button('Edit diagram'))
      }
      await press(button('More'))
      await press(button('Advanced tools'))
      await press(page.getByRole('button', { name: /^Custom blocks/ }))
      await press(button('Add a block type'))
      const form = page.locator('.custom-block-editor')
      await form.waitFor()

      const actions = [form.getByRole('button', { name: 'Save changes', exact: true }), form.getByRole('button', { name: 'Cancel', exact: true })]
      const shape = page.locator('#custom-block-shape')
      for (const one of [...actions, shape]) assert.equal(await hidden(one), null, `${width}px: before anything is scrolled`)

      // Two properties make the form longer than any window, so that something has to scroll.
      for (let count = 0; count < 2; count++) await press(button('Add a property'))
      for (const size of ['100%', '200%']) {
        const at = `${width}px, text at ${size}`
        if (size === '200%') await doubleText(page)
        // Every stop of the keyboard, down the form and back up. Each group of tiles is one stop.
        for (const [key, last] of [[tab, 'Cancel'], [`Shift+${tab}`, 'custom-block-label']]) {
          if (key === tab) await page.locator('#custom-block-label').focus()
          for (let stops = 0; ; stops++) {
            assert(stops < 40, `${at}: ${key} did not reach ${last}`)
            assert.equal(await stillHidden(page, () => focusedControl(page)), null, `${at}: after ${stops} times ${key}`)
            for (const one of actions) assert.equal(await hidden(one), null, `${at}: after ${stops} times ${key}`)
            if (await page.evaluate((wanted) => document.activeElement.id === wanted || document.activeElement.textContent.trim() === wanted, last)) break
            await page.keyboard.press(key)
          }
        }
        for (const group of ['colour', 'icon', 'shape']) {
          const radios = page.locator(`#custom-block-${group} input[type="radio"]`)
          const count = await radios.count()
          await radios.first().focus()
          const chosen = new Set()
          // There and back, since WebKit does not go from the last to the first.
          for (let step = 0; step < 2 * count; step++) {
            await page.keyboard.press(step < count ? 'ArrowRight' : 'ArrowLeft')
            chosen.add(await page.evaluate(() => (document.activeElement.checked ? document.activeElement.id : null)))
            assert.equal(await stillHidden(page, () => focusedControl(page)), null, `${at}: a ${group} chosen with the arrow keys`)
          }
          assert.equal(chosen.size, count, `${at}: the arrow keys chose ${chosen.size} of ${count} in ${group}`)
        }
      }

      // A type whose icon is far down the list opens with that icon on show.
      await page.locator('#custom-block-icon input[type="radio"]').last().focus()
      await page.keyboard.press('Space')
      await page.locator('#custom-block-label').fill('Ledger')
      for (const remove of await form.getByRole('button', { name: /^Remove property/ }).all().then((all) => all.reverse())) await press(remove)
      await press(actions[0])
      await press(button('Change Ledger'))
      assert.equal(await stillHidden(page, async () => page.locator('#custom-block-icon .is-chosen')), null, `${width}px: the chosen icon of a saved type`)
      console.log(`The form of a block type at ${width}px: its actions and Shape are on show from the start, and every control that takes the focus is in the clear, also with the text at 200%.`)
    } finally {
      await context.close()
    }
  }))
}
