import assert from 'node:assert/strict'

const SYSTEM = 'Order handling'

/** Whether the focus comes to an element that matches `selector` within two seconds. */
const comesTo = (page, selector) =>
  page.waitForFunction((one) => document.activeElement?.matches(one), selector, { timeout: 2000 }).then(() => true, () => false)

const focused = (page) => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName)

/**
 * The dialogs the system switcher opens take the focus from the keyboard, keep it, and give it back when they close.
 * `saved` is what the browser keeps once an example is open.
 */
export async function checkSwitcherDialogs(browser, url, saved) {
  // The example's system alone, named otherwise than its root diagram so that the bar shows the switcher.
  const kept = JSON.parse(saved)
  const root = kept.diagrams.find((diagram) => diagram.id === kept.open)
  kept.diagrams = kept.diagrams.filter((diagram) => diagram.systemId === root.systemId)
  kept.systems = { [root.systemId]: { ...kept.systems[root.systemId], name: SYSTEM } }
  const alone = JSON.stringify(kept)

  const withPage = async (width, start, run) => {
    const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce' })
    await context.addInitScript((value) => {
      if (!localStorage.getItem('sruja')) localStorage.setItem('sruja', value)
    }, start)
    const page = await context.newPage()
    page.setDefaultTimeout(10000)
    try {
      await page.goto(url)
      await page.locator('.topbar__diagram-name').waitFor()
      await run(page, page.locator('.topbar .system-switcher__trigger'))
    } finally {
      await context.close()
    }
  }

  // With a second system, which holds one diagram and is open.
  let withBilling = ''
  await withPage(1440, alone, async (page, switcher) => {
    await switcher.press('Enter')
    await page.getByRole('menuitem', { name: 'New system' }).press('Enter')
    await page.locator('#system-new-name').fill('Billing')
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => {
      const { diagrams, systems, open } = JSON.parse(localStorage.getItem('sruja'))
      return systems[diagrams.find((diagram) => diagram.id === open)?.systemId]?.name === 'Billing'
    })
    withBilling = await page.evaluate(() => localStorage.getItem('sruja'))
  })

  const openDialog = async (page, switcher, item, at) => {
    await switcher.press('Enter')
    await page.getByRole('menuitem', { name: item }).press('Enter')
    const dialog = page.getByRole('dialog')
    await dialog.waitFor()
    // Long enough for a late hand-back of the focus to show itself.
    await page.waitForTimeout(150)
    assert(await page.evaluate(() => document.activeElement.closest('[role="dialog"]') !== null), `${at}: the dialog opened with the focus outside it, on ${await focused(page)}`)
    return dialog
  }

  for (const width of [1440, 980]) {
    for (const [item, start] of [['Delete system', alone], ['Move into a system…', withBilling]]) {
      for (const way of ['Escape', 'Cancel']) {
        const at = `${width}px, ${item}, ${way}`
        await withPage(width, start, async (page, switcher) => {
          const dialog = await openDialog(page, switcher, item, at)
          if (way === 'Escape') await page.keyboard.press('Escape')
          else await dialog.getByRole('button', { name: 'Cancel' }).press('Enter')
          await dialog.waitFor({ state: 'detached' })
          assert(await comesTo(page, '.topbar .system-switcher__trigger'), `${at}: closing the dialog left the focus on ${await focused(page)}`)
        })
      }
    }

    const typeNameAndDelete = async (page, dialog, name) => {
      await page.keyboard.type(name)
      await dialog.getByRole('button', { name: /^Delete/ }).press('Enter')
      await dialog.waitFor({ state: 'detached' })
      await page.waitForFunction((one) => !Object.values(JSON.parse(localStorage.getItem('sruja')).systems).some((system) => system.name === one), name)
      await page.waitForTimeout(150)
    }

    await withPage(width, alone, async (page, switcher) => {
      const at = `${width}px, deleting the only system`
      await typeNameAndDelete(page, await openDialog(page, switcher, 'Delete system', at), SYSTEM)
      assert(await comesTo(page, '.topbar .system-switcher__trigger, .topbar__diagram'), `${at}: the focus was left on ${await focused(page)}`)
    })

    // The system that is left has the name of its root diagram, so the bar takes the switcher away.
    const two = withBilling.replaceAll(JSON.stringify(SYSTEM), JSON.stringify(root.name))
    await withPage(width, two, async (page, switcher) => {
      const at = `${width}px, deleting down to a system named as its diagram`
      await typeNameAndDelete(page, await openDialog(page, switcher, 'Delete system', at), 'Billing')
      await switcher.waitFor({ state: 'detached' })
      assert(await comesTo(page, '.topbar__diagram'), `${at}: the focus was left on ${await focused(page)}`)
    })
  }
  console.log('Header: the dialogs of the system switcher take the focus and give it back at 1440 and 980, and deleting a system keeps it in the bar.')
}
