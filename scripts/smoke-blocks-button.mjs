import assert from 'node:assert/strict'
import { libraryExample, resumeIfLanded } from './smoke-landing.mjs'

/*
 * The bar opens Diagrams beside the drawing on desktop and over it on narrow screens (#936): the toggle says which way it points, opens the sidebar over the drawing as its own overlay, and takes
 * the focus back when the overlay is put away. There are no tabs in it: the one tree of diagrams is all the sidebar holds.
 */
export async function checkBlocksButton(browser, url) {
  for (const viewport of [{ width: 900, height: 700 }, { width: 751, height: 715 }, { width: 600, height: 800 }, { width: 390, height: 844 }]) {
    const touch = viewport.width === 390
    const at = `${viewport.width}px`
    const page = await browser.newPage({ viewport, hasTouch: touch, reducedMotion: 'reduce' })
    page.setDefaultTimeout(5000)
    const activate = (locator) => (touch ? locator.tap() : locator.click())
    const toggle = page.locator('#diagrams-toggle')
    const sidebar = page.locator('.diagram-sidebar')
    try {
      await page.goto(url)
      await activate(await libraryExample(page, undefined, activate))
      await resumeIfLanded(page)
      await page.locator('.react-flow__node').nth(6).waitFor()
      // Every one of these widths is too narrow for panels beside the drawing, so the diagrams stand hidden until asked.
      assert.equal(await toggle.getAttribute('aria-expanded'), 'false', `${at}: the bar does not say the diagrams are away`)
      assert.equal(await sidebar.count(), 0, `${at}: the diagrams stand over the drawing unasked`)
      await activate(toggle)
      await sidebar.waitFor()
      assert.equal(await toggle.getAttribute('aria-expanded'), 'true', `${at}: the toggle does not say the diagrams are on show`)
      const tree = page.locator('[role="tree"]')
      await tree.waitFor()
      assert.equal(await page.locator('.diagram-sidebar [role="tab"]').count(), 0, `${at}: the diagrams sidebar holds tabs`)
      // The overlay is dismissed from its own backdrop, and the focus goes back to the toggle that asked for it.
      await activate(page.getByRole('button', { name: 'Dismiss diagrams' }))
      await sidebar.waitFor({ state: 'detached' })
      await page.waitForFunction(() => document.activeElement?.id === 'diagrams-toggle')
      assert.equal(await toggle.evaluate(el => el === document.activeElement), true, `${at}: dismissing the diagrams did not give the focus back to the toggle`)
      // Asked for by keys alone, it opens the same way, and Escape from it hands the focus back too.
      await toggle.focus()
      await page.keyboard.press('Enter')
      await page.locator('#map-filter:focus').waitFor()
      await sidebar.waitFor()
      await page.keyboard.press('Escape')
      await sidebar.waitFor({ state: 'detached' })
      await page.waitForFunction(() => document.activeElement?.id === 'diagrams-toggle')
      assert.equal(await toggle.evaluate(el => el === document.activeElement), true, `${at}: Escape did not give the focus back to the toggle`)
    } finally {
      await page.close()
    }
  }
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  try {
    await page.goto(url)
    await page.locator('.canvas-empty').waitFor()
    // On desktop the sidebar docks on request and stays docked on the next visit.
    const docked = page.locator('.diagram-sidebar')
    assert.equal(await docked.count(), 0)
    await page.locator('#diagrams-toggle').click()
    await docked.waitFor()
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('sruja') ?? '{}').prefs?.paletteOpen === true)
    await page.reload()
    await docked.waitFor()
    assert.equal(await docked.evaluate(el => el.dataset.overlay !== 'true' && Math.round(el.getBoundingClientRect().width) === 264), true, '1440px: the diagrams sidebar is not docked at its own width')
    assert.equal(await page.locator('.canvas-blocks').count(), 0, '1440px: a wide window shows the blocks button')
  } finally {
    await page.close()
  }
  console.log('Diagrams sidebar: from 390 to 900 wide the bar opens the diagrams over the drawing and puts them away, by pointer and by keys, and a wide window keeps them docked beside the drawing.')
}
