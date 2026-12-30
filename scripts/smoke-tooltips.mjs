import assert from 'node:assert/strict'

/*
 * What an icon button says of itself (#647): shown while the pointer rests on it and when the keyboard comes to it, and not
 * when the focus is handed back to it by the sheet it opened. There it stood over the controls below, such as the buttons
 * of the first screen.
 */

/** Whether the focus is on the button, its ring shows, and its tooltip can be seen. */
const read = (button) =>
  button.evaluate((one) => ({
    focused: one === document.activeElement,
    ring: one.matches(':focus-visible') && getComputedStyle(one).outlineStyle !== 'none',
    tip: getComputedStyle(one, '::after').display !== 'none' && getComputedStyle(one, '::after').opacity !== '0',
  }))

/** Hovers, tabs to and opens each button of the bar that opens a sheet, then the actions of a diagram in the Library. */
export async function checkTooltips(browser, url) {
  // WebKit takes Option+Tab to reach a button when full keyboard access is off.
  const tab = browser.browserType().name() === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab'
  for (const viewport of [{ width: 1440, height: 900 }, { width: 1280, height: 800 }]) {
    const at = `${viewport.width}px`
    const page = await browser.newPage({ viewport, reducedMotion: 'reduce' })
    page.setDefaultTimeout(5000)
    const settled = async (button) => {
      // Longer than the fade of a tooltip, which is 110 ms.
      await page.waitForTimeout(200)
      return read(button)
    }
    const awayFromAll = () => page.mouse.move(viewport.width / 2, viewport.height - 200)
    try {
      await page.goto(url)
      await page.getByRole('button', { name: 'Orders example', exact: true }).waitFor()
      const openers = page.locator('.topbar .icon-button[aria-haspopup]')
      const names = await openers.evaluateAll((all) => all.map((one) => one.getAttribute('aria-label')))
      assert(names.includes('More'), `${at}: the bar has no More button`)

      for (const name of names) {
        const button = page.locator('.topbar').getByRole('button', { name, exact: true })
        await button.hover()
        assert.equal((await settled(button)).tip, true, `${at}: ${name} says nothing under the pointer`)
        await awayFromAll()

        // To the button by the keyboard: from the control before it.
        await button.focus()
        await page.keyboard.press(`Shift+${tab}`)
        await page.keyboard.press(tab)
        assert.deepEqual(await settled(button), { focused: true, ring: true, tip: true }, `${at}: ${name}, reached with Tab`)

        for (const open of ['Enter', 'a click']) {
          if (open === 'Enter') await button.press('Enter')
          else await button.click()
          const sheet = page.locator('.topbar [role="dialog"]')
          await sheet.waitFor()
          await awayFromAll()
          if (name === 'More') await sheet.locator('.popover__body button').first().focus()
          await page.keyboard.press('Escape')
          await sheet.waitFor({ state: 'detached' })
          assert.deepEqual(await settled(button), { focused: true, ring: true, tip: false }, `${at}: ${name}, once its sheet opened with ${open} was closed with Escape`)
        }
      }
      // The menu of a row of the Library hands the focus back the same way.
      await page.getByRole('button', { name: 'Orders example', exact: true }).click()
      await page.locator('.react-flow__node').first().waitFor()
      await page.locator('.topbar__home').press('Enter')
      const actions = page.getByRole('dialog', { name: 'Library' }).getByRole('button', { name: /^Actions for / }).first()
      await actions.press('Enter')
      const menu = page.getByRole('menu')
      await menu.waitFor()
      await awayFromAll()
      await page.keyboard.press('Escape')
      await menu.waitFor({ state: 'detached' })
      assert.deepEqual(await settled(actions), { focused: true, ring: true, tip: false }, `${at}: the actions of a diagram, once their menu was closed with Escape`)
      console.log(`Tooltips at ${at}: ${names.join(', ')} says its name under the pointer and on Tab; neither it nor the actions of a diagram in the Library does when what it opened hands the focus back.`)
    } finally {
      await page.close()
    }
  }
}
