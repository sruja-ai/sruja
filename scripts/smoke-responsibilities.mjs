import assert from 'node:assert/strict'

const entries = (count) => Array.from({ length: count }, (_, at) => ({ aspect: `aspect ${at + 1}`, responsible: 'Platform team' }))

/** Opens a diagram that names this many people or teams, on the page of the diagram in Properties. */
async function openProperties(browser, url, count) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(10_000)
  await page.goto(url)
  await page.locator('.canvas-empty').waitFor()
  await page.locator('.topbar__home').first().click()
  const content = { version: 1, nodes: [{ id: 'a', type: 'service', name: 'Orders' }], edges: [], responsibilities: entries(count) }
  await page.locator('#diagram-file').setInputFiles({ name: 'named.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(content)) })
  await page.locator('.react-flow__node').filter({ hasText: 'Orders' }).waitFor()
  await page.getByRole('tab', { name: 'Properties' }).click()
  await page.locator('.responsibilities').waitFor()
  return page
}

const isFocused = (control) => control.evaluate((element) => element === document.activeElement)

/** Adds the last entry a diagram keeps, and removes one entry while another is being changed: the focus and the typed text must stay. */
export async function checkResponsibilities(browser, url) {
  const full = await openProperties(browser, url, 49)
  try {
    await full.getByRole('button', { name: 'Add who is responsible' }).press('Enter')
    await full.keyboard.type('privacy')
    await full.getByLabel('Person or team').fill('Asha')
    await full.keyboard.press('Enter')
    const most = full.getByText('50 is the most a diagram keeps.')
    await most.waitFor()
    assert(await isFocused(most), 'adding the last entry lost the focus')
  } finally {
    await full.close()
  }

  const page = await openProperties(browser, url, 3)
  try {
    await page.getByRole('button', { name: 'Change: Responsible for aspect 3: Platform team' }).press('Enter')
    const aspect = page.getByLabel('Aspect', { exact: true })
    await aspect.fill('half typed')
    await page.getByRole('button', { name: 'Remove: Responsible for aspect 1: Platform team' }).click()
    await page.getByRole('button', { name: 'Remove: Responsible for aspect 1: Platform team' }).waitFor({ state: 'detached' })
    assert.equal(await aspect.inputValue(), 'half typed', 'removing another entry dropped what was typed')
    assert(await isFocused(aspect), 'removing another entry left the open form without the focus')
    await page.keyboard.press('Enter')
    await page.getByText('Responsible for half typed: Platform team').waitFor()
    assert.deepEqual(await page.locator('.responsibilities__line').allInnerTexts(), ['Responsible for aspect 2: Platform team', 'Responsible for half typed: Platform team'])
    assert(await isFocused(page.getByRole('button', { name: 'Change: Responsible for half typed: Platform team' })), 'saving did not return the focus to the entry')
  } finally {
    await page.close()
  }
  console.log('Who is responsible: the focus stays after the last entry a diagram keeps, and an open form keeps its text while another entry is removed.')
}
