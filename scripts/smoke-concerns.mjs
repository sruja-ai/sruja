import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

/** Today is the reader's own day: just after midnight in India UTC is a day behind, and in a New York evening it is a day ahead. */
async function checkLocalDate(browser, url) {
  for (const [timezoneId, now] of [['Asia/Kolkata', '2026-12-24T20:30:00Z'], ['America/New_York', '2026-12-26T01:00:00Z']]) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 844 }, timezoneId })
    page.setDefaultTimeout(6000)
    const button = name => page.getByRole('button', { name, exact: true })
    try {
      await page.clock.setFixedTime(new Date(now))
      await page.goto(url + '?example=orders')
      await page.locator('.react-flow__node').filter({ hasText: 'Orders API' }).click()
      await button('Team concerns').click()
      await button('Add concern').click()
      await page.getByLabel('Impact', { exact: true }).fill('Slow checkout')
      const date = page.getByLabel('Assessment date', { exact: true })
      await date.fill('2026-12-26')
      await page.getByRole('alert').filter({ hasText: 'Choose today or an earlier date.' }).waitFor()
      assert(await button('Keep concern').isDisabled(), `tomorrow was accepted in ${timezoneId}`)
      await date.fill('2026-12-25')
      await button('Keep concern').click()
      await page.getByText(/Assessed 2026-12-25/).waitFor()
    } finally {
      await page.close()
    }
  }
}

export async function checkConcerns(browser, url) {
  await checkLocalDate(browser, url)
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 844 }, hasTouch: width === 390 })
    page.setDefaultTimeout(6000)
    const calls = []
    const source = 'https://reports.example/test'
    await page.route('https://reports.example/**', route => {
      calls.push(route.request().url())
      return route.abort()
    })
    const button = name => page.getByRole('button', { name, exact: true })
    const act = control => width === 390 ? control.tap() : control.click()
    try {
      await page.goto(url)
      // The empty canvas's own way to add a block: the canvas holds another control of the same name beside it now.
      await act(page.locator('#empty-add-block'))
      await page.locator('#quick-add-types').click()
      await page.getByRole('combobox', { name: 'Search for a block to add' }).fill('Service')
      await page.keyboard.press('Enter')
      await page.locator('#quick-add-name').fill('Checkout')
      await page.locator('#quick-add-name').press('Enter')
      await page.locator('.react-flow__node').first().click()
      await act(page.getByRole('tab', { name: 'Properties' }))
      await act(button('Team concerns'))
      for (const [category, status, impact] of [
        ['Cost', 'Hypothesis', 'Long retention might increase spend'],
        ['Performance', 'Observed', 'A slow lookup delayed checkout in the test'],
        ['Technical debt', 'Open question', 'Will the old client delay upgrades?'],
      ]) {
        await act(button('Add concern'))
        const field = name => page.getByLabel(name, { exact: true })
        await page.getByRole('combobox', { name: 'Concern category' }).selectOption(category)
        await page.getByRole('combobox', { name: 'Assessment' }).selectOption(status)
        await field('Impact').fill(impact)
        await field('Responsible owner').fill('Checkout team')
        if (category === 'Performance') {
          await field('Assessment date').fill('2020-04-01')
          await field('Evidence URL').fill(source)
        }
        await act(button('Keep concern'))
      }
      await page.reload()
      await act(page.locator('#topbar-overview'))
      const panel = page.getByRole('region', { name: 'Team concerns' })
      await panel.waitFor()
      assert.equal(await panel.locator('details').count(), 3)
      const journeys = await page.getByRole('region', { name: /^Key journeys/ }).boundingBox()
      assert((await panel.boundingBox()).y >= journeys.y + journeys.height, 'the concerns stand above the key journeys')
      assert.match(await panel.innerText(), /Stale assessment/)
      assert.match(await panel.innerText(), /No source/)
      const item = panel.locator('details').filter({ hasText: 'A slow lookup' })
      await act(item.locator('summary'))
      assert.match(await item.innerText(), /Checkout team/)
      assert.equal(await item.getByRole('link').getAttribute('href'), source)
      assert.equal(await panel.evaluate(el => el.scrollWidth <= el.clientWidth), true)
      await act(item.getByRole('button'))
      await page.locator('.react-flow__node.selected').waitFor()
      await page.goBack()
      await item.locator("summary").waitFor()
      assert(await item.evaluate(el => el.open), "Back should restore the expanded concern")
      await panel.waitFor()
      await page.goto(url)
      await page.locator('.react-flow__node').first().waitFor()
      await act(page.locator(width === 390 ? 'button.topbar__diagram' : '.topbar__home').first())
      await page.locator('#diagram-file').setInputFiles(fileURLToPath(new URL('../docs/examples/checkout-concerns.json', import.meta.url)))
      await page.locator('.react-flow__node').nth(2).waitFor()
      await act(page.locator('#topbar-overview'))
      const observed = panel.locator('details').filter({ hasText: 'load test' }).first()
      await act(observed.locator('summary').first())
      await act(observed.getByText(/Decision · Measure duplicate/))
      assert.match(await observed.innerText(), /Load tests covered one region/)
      await act(observed.getByRole('button', { name: /Place an order/ }))
      const flows = page.getByRole('tab', { name: 'Flows' })
      await flows.waitFor()
      assert.equal(await flows.getAttribute('aria-selected'), 'true')
      await page.goBack()
      await observed.waitFor()
      assert(await observed.evaluate(el => el.open))
      assert.deepEqual(calls, [])
    } finally {
      await page.close()
    }
  }
}
