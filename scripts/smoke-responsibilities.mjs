import assert from 'node:assert/strict'

const NAMED = [{ aspect: 'security', responsible: 'Asha' }, { aspect: 'cost', responsible: 'Finance' }, { aspect: 'data', responsible: 'Ravi' }]
const entries = (count) => Array.from({ length: count }, (_, at) => ({ aspect: `aspect ${at + 1}`, responsible: 'Platform team' }))

/** Opens a diagram with this list of who is responsible, on the page of the diagram in Properties. */
async function openProperties(browser, url, responsibilities, prepare) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(10_000)
  await prepare?.(page)
  await page.goto(url)
  await page.locator('.canvas-empty').waitFor()
  await page.locator('.topbar__home').first().click()
  const content = { version: 1, nodes: [{ id: 'a', type: 'service', name: 'Orders' }], edges: [], responsibilities }
  await page.locator('#diagram-file').setInputFiles({ name: 'named.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(content)) })
  await page.locator('.react-flow__node').filter({ hasText: 'Orders' }).waitFor()
  // Nothing is picked yet, so the first tab of the panel is the diagram's own settings.
  await page.getByRole('button', { name: 'Review panel', exact: true }).click()
  await page.getByRole('tab', { name: 'Diagram settings' }).click()
  return page
}

const EDITOR_CODE = /\/ResponsibilitiesEditor-[^/]*\.js$/

/** The list is fetched when its section is first open. When that fails the section says so, and the review still names people. */
async function checkUnavailableEditor(browser, url) {
  const page = await openProperties(browser, url, entries(1), (opened) => opened.route(EDITOR_CODE, (route) => route.abort('failed')))
  try {
    await page.getByRole('alert').filter({ hasText: 'This part could not be loaded.' }).waitFor()
    await page.locator('.react-flow__node').filter({ hasText: 'Orders' }).waitFor()
    await page.getByRole('tab', { name: 'Review' }).click()
    await page.getByRole('list', { name: 'Who is responsible' }).getByText('Responsible for aspect 1: Platform team').waitFor()
  } finally {
    await page.close()
  }
}

const isFocused = (control) => control.evaluate((element) => element === document.activeElement)

/** Opens one entry's form while another is open: each form has its own text and the focus, and text not saved yet is never dropped. */
async function checkSecondForm(browser, url) {
  const page = await openProperties(browser, url, NAMED)
  const change = (aspect) => page.getByRole('button', { name: `Change: Responsible for ${aspect}:` })
  const aspect = page.getByLabel('Aspect', { exact: true })
  const name = page.getByLabel('Person or team')
  const lines = () => page.locator('.responsibilities__line').allInnerTexts()
  const saved = NAMED.map((one) => `Responsible for ${one.aspect}: ${one.responsible}`)
  try {
    for (const [first, second] of [[0, 1], [2, 0]]) {
      await change(NAMED[first].aspect).click()
      await change(NAMED[second].aspect).click()
      assert.deepEqual([await aspect.inputValue(), await name.inputValue()], [NAMED[second].aspect, NAMED[second].responsible], 'the second form holds the text of the first')
      assert(await isFocused(aspect), 'the second form did not take the focus')
      await page.getByRole('button', { name: 'Save', exact: true }).click()
      assert.deepEqual(await lines(), saved, 'saving the second form changed the list')
    }

    await change('security').click()
    await name.fill('half typed')
    for (const other of [change('cost'), page.getByRole('button', { name: 'Add who is responsible' })]) {
      await other.click()
      await page.getByRole('alert').filter({ hasText: 'Save or cancel this entry before you open another.' }).waitFor()
      assert.equal(await name.inputValue(), 'half typed', 'opening another entry dropped what was typed')
      assert(await isFocused(aspect), 'the form with unsaved text did not take the focus back')
    }
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    await change('cost').click()
    assert.equal(await name.inputValue(), 'Finance')
  } finally {
    await page.close()
  }
}

/** Adds the last entry a diagram keeps, and removes one entry while another is being changed: the focus and the typed text must stay. */
export async function checkResponsibilities(browser, url) {
  const full = await openProperties(browser, url, entries(49))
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

  const page = await openProperties(browser, url, entries(3))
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
  await checkSecondForm(browser, url)
  await checkUnavailableEditor(browser, url)
  console.log('Who is responsible: the focus stays after the last entry a diagram keeps, an open form keeps its text while another entry is removed, a second form has its own text, and a list that cannot be fetched says so.')
}
