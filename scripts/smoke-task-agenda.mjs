import assert from 'node:assert/strict'

export async function checkTaskAgenda(page) {
  const list = page.locator('.task-agenda')
  await list.locator('summary').click()
  const dates = list.locator('select')
  const open = list.getByRole('button', { name: /View discussion · Checkout · Recovery team · due 2020-03-01 · v1/ })
  await open.waitFor()
  assert.doesNotMatch(await list.textContent(), /Confirm deduplication|Test the recovery path/)
  for (const period of ['today', 'week']) {
    await dates.selectOption(period)
    await list.getByText('No matching tasks in the available lists.').waitFor()
    assert.equal(await open.count(), 0)
  }
  await dates.selectOption('overdue')
  for (const width of [1440, 320, 390]) {
    await page.setViewportSize({ width, height: 844 })
    assert.ok(await list.evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'Agenda fits at ' + width)
    const box = await open.boundingBox()
    assert.ok(box && box.height >= 44 && box.width >= 44, 'Discussion target at ' + width)
  }
  await open.tap()
  await page.getByText('Confirm deduplication', { exact: true }).waitFor()
  assert.equal(await list.isVisible(), false)
  assert.equal(await page.getByRole('dialog').count(), 1)
  await page.keyboard.press('Escape')
  await list.locator('button:focus').waitFor()
  assert.equal(await dates.inputValue(), 'overdue')
  await page.getByText('Matching tasks (1)').waitFor()
  await page.getByText(/This scan predates the discussion/).waitFor()
}

export async function checkAgendaReset(page) {
  await page.getByRole('button', { name: 'Maintenance', exact: true }).click()
  const list = page.locator('.task-agenda')
  await list.waitFor()
  assert.match(await list.textContent(), /Recovery team/)
  await page.evaluate(() => window.switchUser())
  await list.waitFor({ state: 'detached' })
  assert.doesNotMatch(await page.locator('.systems-page').textContent(), /Recovery team/)
  await page.getByRole('button', { name: 'On this device' }).click()
}
