import assert from 'node:assert/strict'
import { resumeIfLanded } from './smoke-landing.mjs'

/** The first row's menu overlaps other open buttons. Real clicks must stay on that row. */
export async function checkLibraryActions(browser, url) {
  await checkMakingOnPhone(browser, url)
  const page = await browser.newPage({ viewport: { width: 1024, height: 664 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(5000)
  const library = page.getByRole('button', { name: /^Sruja — Library/ })
  const rows = page.locator('.library__row')
  const actions = rows.first().getByRole('button', { name: 'Actions for Orders system example', exact: true })
  try {
    await page.goto(url + '?example=orders')
    await page.locator('.react-flow__node').first().waitFor()
    await library.click()
    const original = await rows.locator('.library__name').allTextContents()
    // The example took the place of the blank system a first visit starts with.
    assert.deepEqual(original.toSorted(), ['Orders API, inside', 'Orders system example'])

    await actions.click()
    await page.getByRole('menuitem', { name: 'Rename' }).click()
    const rename = page.getByRole('textbox', { name: 'New name for Orders system example' })
    await rename.waitFor()
    await rename.fill('Discard this name')
    await rename.press('Escape')
    await actions.waitFor()
    assert(await actions.isVisible(), 'Escape closed the Library while canceling rename')
    assert.equal(await actions.evaluate((el) => document.activeElement === el), true, 'Escape did not restore focus to Actions button')

    const menu = page.getByRole('menu', { name: 'Actions for Orders system example' })
    await actions.click()
    await menu.waitFor()
    await actions.press('Escape')
    await menu.waitFor({ state: 'hidden' })
    assert(await actions.isVisible(), 'Escape closed the Library with the menu')
    await page.keyboard.press('Escape')
    await actions.waitFor({ state: 'hidden' })
    await library.click()

    const choose = async (name, action) => {
      await page.getByRole('button', { name: `Actions for ${name}`, exact: true }).click()
      await page.getByRole('menuitem', { name: action, exact: true }).click()
    }
    const current = rows.locator('[aria-current="true"] .library__name')
    const child = 'Orders API, inside'
    const copy = child + ' (2)'
    await choose(child, 'Duplicate')
    await library.click()
    assert.equal(await current.innerText(), copy)
    assert.equal(await rows.count(), original.length + 1)

    await choose(copy, 'Rename')
    const input = page.getByRole('textbox', { name: `New name for ${copy}` })
    await input.fill('Scratch diagram')
    // Native Tab would also blur the field. Verify the dialog took control of the key.
    const handled = await input.evaluate((field) =>
      !field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })),
    )
    assert(handled, 'Tab escaped the dialog focus trap')
    await page.locator('.topbar__diagram-name').filter({ hasText: /^Scratch diagram$/ }).waitFor()
    assert.equal(await current.innerText(), 'Scratch diagram')

    await choose(child, 'Open')
    await library.click()
    assert.equal(await current.innerText(), child)
    await choose('Scratch diagram', 'Delete')
    await page.getByRole('button', { name: 'Delete', exact: true }).click()
    await library.click()
    assert.deepEqual((await rows.locator('.library__name').allTextContents()).toSorted(), original.toSorted())

    await choose('Orders system example', 'Open')
    await library.click()

    await actions.click()
    await page.getByRole('menuitem', { name: 'Duplicate system' }).click()
    await library.click()
    await rows.first().getByText('Orders system example (2) overview', { exact: true }).waitFor()
    const copied = await rows.locator('.library__name').allTextContents()
    assert.equal(copied.length, original.length + 2)
    for (const name of original) assert(copied.includes(name))

    await choose('Orders system example (2) overview', 'Rename')
    const overview = page.getByRole('textbox', { name: 'New name for Orders system example (2) overview' })
    await overview.fill('Draft')
    const openerClicks = await page.evaluate(() => {
      const btn = [...document.querySelectorAll('button')].find((b) => /Library/.test(b.getAttribute('aria-label') ?? ''))
      const state = { clicks: 0, keyupFired: false }
      const onClick = () => { state.clicks += 1 }
      const onKeyup = (event) => { if (event.key === 'Enter') state.keyupFired = true }
      btn?.addEventListener('click', onClick)
      window.addEventListener('keyup', onKeyup, { capture: true })
      window.__renameProbe = {
        result: () => {
          btn?.removeEventListener('click', onClick)
          window.removeEventListener('keyup', onKeyup, { capture: true })
          return {
            clicks: state.clicks,
            keyupFired: state.keyupFired,
            activeLabel: document.activeElement?.getAttribute('aria-label') ?? '',
            activeText: document.activeElement?.textContent ?? '',
            dialogOpen: Boolean(document.querySelector('[role="dialog"][aria-label="Library"]')),
          }
        },
      }
      return Boolean(btn)
    })
    assert(openerClicks, 'Library opener button not found')
    await overview.press('Enter')
    const draftActions = page.getByRole('button', { name: 'Actions for Draft', exact: true })
    await draftActions.waitFor()
    await page.locator('.topbar__diagram-name').filter({ hasText: /^Draft$/ }).waitFor()
    const probe = await page.evaluate(() => window.__renameProbe.result())
    assert.equal(probe.keyupFired, true, 'Enter keyup never fired')
    assert.equal(probe.clicks, 0, 'Enter rename activated the Library opener button')
    assert.equal(probe.dialogOpen, true, 'Enter rename closed the Library dialog')
    assert.equal(probe.activeLabel, 'Actions for Draft', `Focus landed on ${probe.activeLabel || probe.activeText} instead of Actions for Draft`)
    assert.equal(await current.innerText(), 'Draft')
  } finally {
    await page.close()
  }
}

/** A phone opens every diagram to be looked at. New and Duplicate system work there too, and New ends ready to draw. */
async function checkMakingOnPhone(browser, url) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' })
  const page = await context.newPage()
  page.setDefaultTimeout(5000)
  const button = (name) => page.getByRole('button', { name, exact: true })
  const openLibrary = () => page.getByRole('button', { name: /^Library — / }).tap()
  const offers = async (label) => {
    await button('More').tap()
    await button(label).waitFor()
    await page.keyboard.press('Escape')
  }
  try {
    await page.goto(url + '?example=orders')
    await resumeIfLanded(page)
    await offers('Edit diagram')

    await openLibrary()
    await button('Actions for Orders system example').tap()
    await page.getByRole('menuitem', { name: 'Duplicate system' }).tap()
    await page.locator('.topbar__diagram-name').filter({ hasText: 'Orders system example (2) overview' }).waitFor()
    await offers('Edit diagram')

    await openLibrary()
    await button('New').tap()
    await page.getByRole('heading', { name: 'Start a system diagram' }).waitFor()
    const title = page.getByRole('textbox', { name: 'Name your system', exact: true })
    assert.equal(await title.inputValue(), '')
    await title.tap()
    await title.fill('Fulfilment')
    await title.press('Enter')
    await page.locator('.topbar__diagram-name').filter({ hasText: /^Fulfilment$/ }).waitFor()
    // Offered only while the diagram can be changed.
    await offers('View only')
  } finally {
    await context.close()
  }
}
