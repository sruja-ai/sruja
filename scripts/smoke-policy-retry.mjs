import assert from 'node:assert/strict'

/** Retry on the same control without letting Playwright move focus back to it. */
export async function checkPolicyRetry(browser, url) {
  for (const width of [320, 1440]) {
    const touch = width === 320
    const page = await browser.newPage({ viewport: { width, height: 680 }, hasTouch: touch, isMobile: touch })
    page.setDefaultTimeout(5000)
    try {
      const button = (name) => page.getByRole('button', { name })
      await page.goto(url)
      await button('Try a review').click()
      await page.locator('.react-flow__node').first().waitFor()
      await button(/^More/).first().press('Enter')
      await page.getByText('Check against a policy', { exact: true }).first().click()
      const feedback = page.locator('.policy__import')
      const status = feedback.getByRole('status')
      await page.locator('#policy-file').setInputFiles({ name: 'team.json', mimeType: 'application/json', buffer: Buffer.from('{') })
      await status.getByText(/malformed JSON/).waitFor()

      const address = new URL('retry.json', url).href
      const policy = {
        schemaVersion: 1, id: 'retry-policy', name: 'Retry policy', version: '1.0.0', maintainer: 'Test', description: 'Retry test',
        rules: [{ id: 'retry', severity: 'warn', appliesTo: ['queue'], question: 'Retry?', why: 'Recovery' }],
      }
      const existing = { ...policy, id: 'team-policy', name: 'Team policy' }
      await page.locator('#policy-file').setInputFiles({
        name: 'team.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(existing)),
      })
      await status.getByText(/1 check read/).waitFor()
      const results = page.locator('.policy__result')
      let requests = 0
      await page.route(address, (route) => route.fulfill(++requests === 2 ? { json: policy } : { status: 503 }))
      await page.locator('#policy-url').fill(address)
      await page.keyboard.press('Tab')
      const fetch = button(/^Fetch$/)
      for (const expected of [/HTTP 503/, /1 check read/, /HTTP 503/]) {
        if (touch) await fetch.tap()
        else {
          assert(await fetch.evaluate((el) => el === document.activeElement))
          await page.keyboard.press('Enter')
        }
        await status.getByText(expected).waitFor()
        assert.equal(await feedback.getByRole('status').count(), 1)
        assert.match(await feedback.innerText(), /team\.json contains malformed JSON/)
        assert.match(await results.first().innerText(), /Team policy/)
        assert.equal(await results.count(), requests === 1 ? 1 : 2)
        if (requests === 2) assert.doesNotMatch(await feedback.innerText(), /HTTP 503/)
      }
      assert.equal(requests, 3)
      assert.match(await results.nth(1).innerText(), /Retry policy/)
      await feedback.locator('summary').click()
      assert.match(await feedback.locator('details').innerText(), /1 check read/)
    } finally {
      await page.close()
    }
  }
}
