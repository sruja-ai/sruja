import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

export async function checkReserve(page, triple) {
  const headroom = page.getByLabel('Headroom per instance')
  const unavailable = page.getByLabel('Unavailable instances per service')
  await headroom.selectOption('20')
  await page.getByText(/Store · 480 req.*1 more at target · Target 240/).waitFor()
  await unavailable.selectOption('1')
  await page.getByText(/Store · 480 req.*2 more at target · Target 240/).waitFor()
  await page.getByText(/known loads need 2 additional instances with reserve and 0 without/).waitFor()
  assert.deepEqual(await triple.locator('td').allTextContents(), ['1 of 2', '1', '2'])
  for (const width of [1440, 320, 390]) {
    await page.setViewportSize({ width, height: 844 })
    assert.ok(await page.locator('.portfolio').evaluate(el => el.scrollWidth <= el.clientWidth + 1))
    for (const select of [headroom, unavailable]) {
      const box = await select.boundingBox()
      assert.ok(box && box.height >= 44 && box.width >= 44, 'Reserve control must be easy to tap at ' + width)
    }
  }
  await page.getByRole('button', { name: 'Maintenance', exact: true }).click()
  await page.getByText(/Plan includes 20% headroom/).waitFor()
  const waiting = page.waitForEvent('download')
  await page.getByText('Download shown rows').click()
  const file = await waiting
  const report = JSON.parse(await readFile(await file.path(), 'utf8'))
  assert.deepEqual(report.scenario.reserve, { headroomPercent: 20, unavailablePerService: 1 })
  assert.deepEqual(report.trafficScenarios.map(row => row.extra), [0, 1, 2, 4, 8])
  assert.equal(report.systems[0].diagrams[0].plan.find(row => row.name === 'Store').extra, 2)
  await page.getByText('Leadership brief', { exact: true }).click()
  const brief = page.locator('.portfolio__brief')
  await brief.waitFor()
  assert.match(await brief.textContent(), /20% headroom · 1 instance unavailable per active service/)
  assert.match(await brief.textContent(), /2 additional instances for sized entries only/)
  await page.getByText('Leadership brief', { exact: true }).click()
  await page.getByText('Plan peak traffic').click()
  assert.equal(await headroom.inputValue(), '20')
  assert.equal(await unavailable.inputValue(), '1')
  await unavailable.selectOption('0')
  await headroom.selectOption('0')
  assert.deepEqual(await triple.locator('td').allTextContents(), ['0 of 2', '1', '0'])
}
