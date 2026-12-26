import assert from 'node:assert/strict'

export async function checkPortfolioHistory(page, report) {
  const input = page.locator('input[name=portfolio-baseline]')
  const history = page.locator('.portfolio-history')
  const brief = page.locator('.portfolio__brief')
  const download = page.getByText('Download brief')
  const file = data => ({ name: 'weekly.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) })
  const earlier = structuredClone(report)
  earlier.scannedAt = new Date(Date.parse(report.scannedAt) - 7 * 86400000).toISOString()
  earlier.systems[0].owner = 'PrivatePreviousOwner'
  earlier.systems[0].overdueFollowUps = 0
  await input.setInputFiles([file(report), file(report)])
  await page.getByText('Choose only one report per scan time.').waitFor()
  assert.ok(await download.isDisabled())
  await input.setInputFiles([file(report), file({})])
  await page.getByText(/Could not read all selected files/).waitFor()
  assert.ok(await download.isDisabled())
  await input.setInputFiles(Array.from({ length: 13 }, () => file(report)))
  await page.getByText('Choose up to 12 reports, at most 5 MiB each and 20 MiB in total.').waitFor()
  assert.ok(await download.isDisabled())
  const partial = structuredClone(report)
  partial.complete = false
  partial.systems[0].openFollowUps = null
  partial.systems[0].overdueFollowUps = null
  await input.setInputFiles([file(earlier), file(partial)])
  await history.getByText(/includes an incomplete scan/).waitFor()
  await history.locator('select').selectOption('overdueFollowUps')
  await history.getByText(/No comparable data/).waitFor()
  assert.equal(await history.locator('li').count(), 0)
  await input.setInputFiles([file(report), file(earlier)])
  await history.waitFor()
  await history.locator('select').selectOption('overdueFollowUps')
  assert.deepEqual(await history.locator('li strong').allTextContents(), ['0 of 1', '1 of 1', '1 of 1'])
  await page.getByText('Owner · Commerce → Platform').waitFor()
  await page.locator('select[name=history-baseline]').selectOption('1')
  await page.getByText('Owner · PrivatePreviousOwner → Platform').waitFor()
  const summary = await brief.textContent()
  assert.ok(summary.includes('CHANGE SINCE ' + earlier.scannedAt))
  assert.match(summary, /HISTORY · SYSTEMS AFFECTED/)
  assert.doesNotMatch(summary, /Checkout|PrivatePreviousOwner|Commerce|Platform|Recovery team/)
  for (const width of [1440, 320, 390]) {
    await page.setViewportSize({ width, height: 844 })
    assert.ok(await page.locator('.portfolio').evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'History fits at ' + width)
  }
}
