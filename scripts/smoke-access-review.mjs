import assert from 'node:assert/strict'
import { meShares, meWatching } from '../server/src/routes/session.ts'

export async function routeMyLinks(page, service) {
  await page.route(/\/me\/(shares|watching)$/, async route => {
    const request = route.request()
    const handler = request.url().endsWith('/shares') ? meShares : meWatching
    let body
    const response = { statusCode: 0, setHeader() {}, end(text) { body = text } }
    await handler(new Request(request.url(), { headers: request.headers() }), response, service, service)
    await route.fulfill({ status: response.statusCode, body, contentType: 'application/json' })
  })
}

export async function checkAccessReview(page, id) {
  await page.evaluate(() => window.openLibrary())
  await page.getByRole('button', { name: 'Review teammate access' }).click()
  const review = page.getByRole('region', { name: 'Teammate access' })
  await review.getByLabel('Teammate email').fill('USER99@example.org')
  let release
  const held = new Promise(resolve => { release = resolve })
  const access = '**/s/' + id + '/access'
  const started = new Promise(resolve => {
    void page.route(access, async route => {
      resolve()
      await held
      await route.fallback()
    }, { times: 1 })
  })
  await review.getByText('Check access').click()
  await started
  await review.getByRole('button', { name: 'Cancel scan' }).click()
  const finished = page.waitForResponse(access)
  release()
  await finished
  assert.equal(await review.getByText('Named reader without a linked account').count(), 0)
  await review.getByText('Check access').click()
  await review.getByText('Named reader without a linked account').waitFor()
  assert.equal(await review.evaluate(el => el.scrollWidth <= el.clientWidth), true)
  assert.doesNotMatch(await review.innerText(), /user98/i)
  await review.getByLabel('Teammate email').fill('missing@example.org')
  assert.equal(await review.getByText('Named reader without a linked account').count(), 0)
  await review.getByText('Check access').click()
  await review.getByText(/0 with this address · 1 other Workspace-wide/).waitFor()
  await review.getByRole('button', { name: 'Review Checkout' }).click()
  assert.equal(await page.evaluate(async () => (await import('/src/state/ui.ts')).useUi.getState().linkSettings?.id), id)
  await page.evaluate(() => window.switchUser())
  await review.waitFor({ state: 'detached' })
  await page.getByText('Signed in as other@example.org').waitFor()
  assert.equal(await page.getByTestId('my-links').getByText('Checkout', { exact: true }).count(), 0)
}
