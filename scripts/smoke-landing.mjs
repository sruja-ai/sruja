/**
 * The example opens as the system overview on a phone-sized screen (#932): a first fit of a big drawing sits far below
 * the readable line there, so the page says what the system is for instead, and the drawing is one switch away. A walk
 * that wants the drawing asks for it here: the helper waits out the landing, resumes the diagram when the overview
 * stands, and returns with the drawing's own blocks on the page.
 */
export async function resumeIfLanded(page, ready = '.react-flow__node') {
  await page.locator('.ovpage, .ovpage-loading, .react-flow__node').first().waitFor()
  // The landing says itself a frame after the blocks are measured: let it settle before asking what is on show.
  await page.waitForTimeout(500)
  if ((await page.locator('.ovpage, .ovpage-loading').count()) > 0) {
    await page.getByRole('button', { name: /Resume diagram/ }).click()
    await page.locator('.ovpage').waitFor({ state: 'detached' })
  }
  await page.locator(ready).first().waitFor()
}

/**
 * Adds a block of the named kind through the canvas's own way (#936): the add control on the canvas, the search, and the
 * list. The canvas add stands only while the diagram is being drawn in, so a view-only page must be put in edit mode
 * first. `activate` taps where a finger is the pointer.
 */
export async function addCanvasBlock(page, label, activate) {
  await (activate ?? ((control) => control.click()))(page.locator('#canvas-add-button'))
  await (activate ?? ((control) => control.click()))(page.locator('#quick-add-types'))
  const search = page.locator('#quick-add-search')
  await search.waitFor()
  await search.fill(label)
  await page.locator('#quick-add-list [role="option"]').filter({ hasText: label }).first().click()
  if (label !== 'Note') {
    await page.locator('#quick-add-name').fill('Orders ' + label)
    await page.locator('#quick-add-name').press('Enter')
  }
}

/** Opens the diagrams sidebar if it is hidden, by the bar's own toggle, and returns the toggle. */
export async function openDiagrams(page) {
  const toggle = page.locator('#diagrams-toggle')
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click()
  await page.locator('.diagram-sidebar .palette').waitFor()
  return toggle
}

/** Reach the offline samples through the same opt-in disclosure as a visitor. */
export async function libraryExample(page, name = 'Orders system example', activate = control => control.click()) {
  await activate(page.getByRole('button', { name: /^(Sruja — )?Library/ }).first())
  const section = page.locator('.library__examples')
  await activate(section.locator('summary'))
  return section.getByRole('button', { name: new RegExp('^' + name) })
}
