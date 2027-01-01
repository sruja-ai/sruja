// After vite build, run node scripts/smoke-openrouter.mjs. Every external request is intercepted.
// One entry point, the Ask AI panel, connects OpenRouter: the PKCE exchange, the key that stays in
// the tab, the question and chosen context that go to the provider, and the stops along the way.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { preview } from 'vite'

const { hosting } = JSON.parse(readFileSync(new URL('../firebase.json', import.meta.url), 'utf8'))
const app = hosting.find(site => site.site === 'sruja-app')
const headers = Object.fromEntries(app.headers.find(rule => rule.source === '**').headers.map(({ key, value }) => [key, value]))
assert(headers['Content-Security-Policy'])
const server = await preview({ preview: { headers, host: '127.0.0.1', port: 0, open: false } })
const browser = await chromium.launch()
try {
  for (const width of [1280, 1920, 375]) {
    const context = await browser.newContext({ viewport: { width, height: width === 1920 ? 1080 : 820 }, hasTouch: width < 600, reducedMotion: 'reduce' })
    const page = await context.newPage()
    page.setDefaultTimeout(6000)
    const url = new URL(server.resolvedUrls.local[0])
    const key = 'mock-openrouter-secret'
    const answer = '<img src="https://invalid.example"> Review the order path.'
    let login
    const exchanges = []
    const chats = []
    const leaks = []
    const requests = []
    const errors = []
    context.on('page', p => p.on('pageerror', error => errors.push(error.message)))
    page.on('pageerror', error => errors.push(error.message))
    context.on('console', entry => { if (entry.text().includes(key)) leaks.push('console') })
    await context.route('**/*', async route => {
      const request = route.request()
      const target = new URL(request.url())
      requests.push(target.pathname)
      if (target.href.includes(key) || request.postData()?.includes(key)) leaks.push('request')
      if (target.origin === url.origin) return route.continue()
      if (target.origin !== 'https://openrouter.ai') return route.abort()
      if (target.pathname === '/auth') {
        login = target.searchParams
        return route.fulfill({ contentType: 'text/html', body: '<title>Mock authorization</title>' })
      }
      const headers = { 'access-control-allow-origin': url.origin, 'access-control-allow-headers': 'Content-Type,Authorization', 'access-control-allow-methods': 'POST' }
      if (request.method() === 'OPTIONS') return route.fulfill({ headers })
      if (target.pathname === '/api/v1/auth/keys') {
        exchanges.push(request.postDataJSON())
        return route.fulfill({ headers, json: { key } })
      }
      if (target.pathname === '/api/v1/chat/completions') {
        chats.push(request)
        if (chats.length === 2) return
        return route.fulfill({ headers, json: { choices: [{ message: { content: answer } }] } })
      }
      return route.abort()
    })
    const button = name => page.getByRole('button', { name, exact: true })
    const panel = page.getByRole('dialog', { name: 'Architecture assistant' })
    const openPanel = async () => {
      const toggle = page.locator('#assistant-toggle')
      if (await toggle.count() > 0) await toggle.click()
      else {
        await button('More').click()
        await page.getByRole('button', { name: /^Ask AI/ }).click()
      }
      await panel.waitFor()
    }
    const chooseCustom = async () => {
      await panel.getByLabel('Model').selectOption('custom')
      await panel.getByLabel('OpenRouter model ID').fill('example/testing')
    }
    const authorize = async (rightState) => {
      const opening = context.waitForEvent('page')
      await panel.getByText('Connect OpenRouter').click()
      const popup = await opening
      await popup.waitForURL('https://openrouter.ai/auth?**')
      assert(await popup.evaluate(() => window.opener === null))
      assert.equal(login.get('limit'), '1')
      assert.equal(login.get('expiration'), '1-hour')
      assert.equal(login.get('code_challenge_method'), 'S256')
      assert.equal(login.get('callback_url'), url.origin + '/openrouter/callback.html')
      assert(!login.has('code_verifier'))
      const callback = new URL(login.get('callback_url'))
      callback.searchParams.set('code', 'mock-code')
      callback.searchParams.set('state', rightState ? String(login.get('state')) : 's'.repeat(43))
      await Promise.all([popup.waitForEvent('close'), popup.goto(callback.href, { waitUntil: 'commit' })])
    }

    await page.goto(url.href)
    await page.locator('#empty-add-block').click()
    await page.locator('#quick-add-name').fill('Orders')
    await page.locator('#quick-add-name').press('Enter')
    await page.locator('.react-flow__node').first().waitFor()
    assert.equal(requests.some(p => p.includes('OpenRouterAsk')), false)
    await openPanel()
    assert.equal(await panel.getByRole('link', { name: 'Connect via MCP' }).getAttribute('href'), '?mcp=1#setup')
    await panel.locator('textarea[name="assistant-question"]').focus()
    await page.keyboard.press('Control+z')
    assert.equal(await page.locator('.react-flow__node').count(), 1)
    await chooseCustom()
    await panel.locator('textarea[name="assistant-question"]').fill('Any single point of failure?')
    // No context by default: the send stays blocked until connected, and nothing is shared before.
    assert(await button('Send question').isDisabled())
    assert.equal(chats.length, 0)
    // A return with a state that does not match this tab's ask redeems nothing.
    await authorize(false)
    assert.equal(exchanges.length, 0)
    await button('Stop').click()
    const earlier = login.get('state')
    await authorize(true)
    assert.notEqual(login.get('state'), earlier)
    await panel.getByText('Disconnect').waitFor()
    assert.equal(exchanges.length, 1)
    assert.equal(exchanges[0].code, 'mock-code')
    assert.equal(createHash('sha256').update(exchanges[0].code_verifier).digest('base64url'), login.get('code_challenge'))
    const body = panel.locator('.assistant__body')
    assert(await body.evaluate(node => node.scrollWidth <= node.clientWidth + 1))
    await button('Send question').click()
    await panel.getByText(answer, { exact: true }).waitFor()
    assert.equal(await panel.locator('img').count(), 0)
    assert.equal(chats.length, 1)
    const sent = chats[0].postDataJSON()
    assert.equal(sent.model, 'example/testing')
    assert.deepEqual(JSON.parse(sent.messages[1].content), { question: 'Any single point of failure?', context: '' })
    assert.equal(chats[0].headers().authorization, 'Bearer ' + key)
    assert(!chats[0].headers().referer)
    assert.equal(await page.evaluate(secret => JSON.stringify([localStorage, sessionStorage, document.body.innerText]).includes(secret), key), false)
    // A send that never answers can be stopped, and the bill for it is said where it happened.
    await panel.locator('textarea[name="assistant-question"]').fill('And the retries?')
    await button('Send question').click()
    await button('Stop').click()
    await panel.getByText('Stopped. Requests already sent may still be billed.').waitFor()
    await button('Disconnect').click()
    assert(await button('Send question').isDisabled())
    await button('End chat').click()
    await panel.waitFor({ state: 'detached' })
    await openPanel()
    await chooseCustom()
    await panel.getByText('Connect OpenRouter').waitFor()
    await page.keyboard.press('Escape')
    await panel.waitFor({ state: 'hidden' })
    if (process.env.OPENROUTER_SHOTS) await page.screenshot({ path: 'node_modules/openrouter-' + width + '.png' })
    assert.deepEqual(leaks, [])
    assert.deepEqual(errors, [])
    await context.close()
    console.log('Mock OpenRouter browser checks passed at ' + width + 'px')
  }
} finally {
  await browser.close()
  await server.close()
}
