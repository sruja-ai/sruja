import assert from 'node:assert/strict'
import { resumeIfLanded } from './smoke-landing.mjs'

/**
 * A policy fetch still pending when its dialog is dismissed is stopped, and the dialog reopened starts clean: no outcome
 * of it, no policy of it, and its address not kept. What the session had chosen and noted stands, and a retry from the
 * reopened dialog imports (#387). At the width of a phone the dismissal is a tap on the dialog's Close button; at the
 * width of a laptop it is Escape. A reload keeps neither the policy nor the address: both were of that visit only.
 */
export async function checkPolicyDismiss(browser, url) {
  for (const width of [320, 1440]) {
    const touch = width === 320
    const page = await browser.newPage({ viewport: { width, height: 680 }, hasTouch: touch, isMobile: touch })
    page.setDefaultTimeout(5000)
    try {
      const button = (name) => page.getByRole('button', { name })
      const dialog = page.getByRole('dialog', { name: 'Check against a policy' })
      const open = async () => {
        await button(/^More/).first().press('Enter')
        await page.getByRole('button', { name: 'Advanced tools' }).press('Enter')
        await page.getByText('Check against a policy', { exact: true }).first().click()
        await dialog.waitFor()
      }
      const fetchPolicy = async () => {
        const fetch = button(/^Fetch$/)
        if (touch) await fetch.tap()
        else {
          await page.keyboard.press('Tab')
          assert(await fetch.evaluate((el) => el === document.activeElement))
          await page.keyboard.press('Enter')
        }
      }
      await page.goto(url)
      await button('Orders example').click()
      await resumeIfLanded(page)
      await open()
      const feedback = page.locator('.policy__import')
      const status = feedback.getByRole('status')
      const results = page.locator('.policy__result')
      const chosen = page.locator('#policy-choose-reliability-basics')
      const address = new URL('private-policy.json', url).href
      const policy = {
        schemaVersion: 1, id: 'dismissed-policy', name: 'Dismissed policy', version: '1.0.0', maintainer: 'Test', description: 'Dismissal test',
        rules: [{ id: 'dismiss', severity: 'warn', appliesTo: ['queue'], question: 'Dismissed?', why: 'Recovery' }],
      }
      const clean = async (when) => {
        assert.equal((await status.innerText()).trim(), '', `${when}: an import outcome is on show`)
        assert.equal(await page.locator('#policy-url').inputValue(), '', `${when}: an address was kept`)
        assert.doesNotMatch(await dialog.innerText(), /Dismissed policy|private-policy\.json/, `${when}: the dismissed read left something behind`)
      }

      // A chosen policy with a note on it, to see both stand.
      await chosen.check()
      await dialog.locator('.policy__question input').first().fill('Deferred until migration')
      await dialog.getByRole('button', { name: /^Set aside/ }).first().click()
      await page.getByText('Question set aside.').waitFor()
      assert.equal(await results.count(), 1)

      // The response is held for good, until the dialog has been dismissed.
      await page.route(address, () => {})
      const stopped = page.waitForEvent('requestfailed', { predicate: (request) => request.url() === address })
      await page.locator('#policy-url').fill(address)
      await fetchPolicy()
      await button('Reading…').waitFor()
      if (touch) await dialog.getByRole('button', { name: 'Close', exact: true }).tap()
      else await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'detached' })
      assert.equal((await stopped).failure()?.errorText, 'net::ERR_ABORTED', 'the dismissal did not stop the pending request')

      await open()
      await clean('after the dialog was reopened')
      assert.equal(await results.count(), 1)
      assert.equal(await chosen.isChecked(), true)
      assert.match(await dialog.innerText(), /Deferred until migration/)

      // A retry from the reopened dialog imports, and what the session had stands.
      await page.unroute(address)
      await page.route(address, (route) => route.fulfill({ json: policy }))
      await page.locator('#policy-url').fill(address)
      await fetchPolicy()
      await status.getByText(/1 check read/).waitFor()
      assert.equal(await results.count(), 2)
      assert.match(await results.nth(1).innerText(), /Dismissed policy/)
      assert.equal(await chosen.isChecked(), true)
      assert.match(await dialog.innerText(), /Deferred until migration/)

      await page.reload()
      await page.locator('.react-flow__node').first().waitFor()
      await open()
      await clean('after a reload')
      assert.equal(await results.count(), 0)
    } finally {
      await page.close()
    }
  }
}
