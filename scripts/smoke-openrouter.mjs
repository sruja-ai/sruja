// After vite build, run node scripts/smoke-openrouter.mjs. Every external request is intercepted.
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
    const open = async () => {
      await button('More').click()
      const advanced = button('Advanced tools')
      if (await advanced.getAttribute('aria-expanded') === 'false') await advanced.click()
      await page.getByRole('button', { name: /^Ask about this diagram/ }).click()
      await page.getByRole('dialog', { name: 'Ask about this diagram' }).waitFor()
    }
    await page.goto(url.href)
    await page.locator('#empty-add-block').click()
    await page.locator('#quick-add-name').fill('Orders')
    await page.locator('#quick-add-name').press('Enter')
    await page.locator('.react-flow__node').first().waitFor()
    assert.equal(requests.some(p => p.includes('OpenRouterAsk')), false)
    await open()
    const connections = page.getByRole('link', { name: 'Manage Claude Code and Codex connections' })
    assert.equal(await connections.getAttribute('href'), 'https://app.sruja.ai/?mcp=1')
    await page.locator('.open-router-dialog [role="dialog"]').focus()
    await page.keyboard.press('Control+z')
    assert.equal(await page.locator('.open-router [role="alert"]').count(), 0)
    const previewText = await page.locator('.open-router pre').innerText()
    assert.equal(previewText, '1. "Orders" ("unclassified")')
    assert.equal(login, undefined)
    await page.getByLabel('OpenRouter model ID').fill('example/testing')
    await page.getByLabel('Your question').fill('Any single point of failure?')
    assert(await button('Send').isDisabled())
    const opening = context.waitForEvent('page')
    await button('Connect OpenRouter').click()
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
    callback.searchParams.set('state', 's'.repeat(43))
    await Promise.all([popup.waitForEvent('close'), popup.goto(callback.href, { waitUntil: 'commit' })])
    assert.equal(exchanges.length, 0)
    await button('Stop').click()
    const returned = context.waitForEvent('page')
    const earlier = login.get('state')
    await button('Connect OpenRouter').click()
    const authorized = await returned
    await authorized.waitForURL('https://openrouter.ai/auth?**')
    assert.notEqual(login.get('state'), earlier)
    callback.searchParams.set('state', login.get('state'))
    await Promise.all([authorized.waitForEvent('close'), authorized.goto(callback.href, { waitUntil: 'commit' })])
    await button('Disconnect').waitFor()
    assert.equal(exchanges.length, 1)
    assert.equal(exchanges[0].code, 'mock-code')
    assert.equal(createHash('sha256').update(exchanges[0].code_verifier).digest('base64url'), login.get('code_challenge'))
    assert.equal(chats.length, 0)
    const card = page.locator('.dialog__card')
    assert(await card.evaluate(node => node.scrollWidth <= node.clientWidth + 1))
    await button('Send').click()
    await page.getByText(answer, { exact: true }).waitFor()
    assert.equal(await card.locator('img').count(), 0)
    assert.equal(chats.length, 1)
    const sent = chats[0].postDataJSON()
    assert.equal(sent.model, 'example/testing')
    assert.equal(sent.messages[1].content, 'Diagram data\n' + previewText + '\n\nQuestion\nAny single point of failure?')
    assert.equal(chats[0].headers().authorization, 'Bearer ' + key)
    assert(!chats[0].headers().referer)
    assert.equal(await page.evaluate(secret => JSON.stringify([localStorage, sessionStorage, document.body.innerText]).includes(secret), key), false)
    if (process.env.OPENROUTER_SHOTS) await page.screenshot({ path: 'node_modules/openrouter-' + width + '.png' })
    await button('Send').click()
    await button('Stop').click()
    await button('Disconnect').click()
    assert(await button('Send').isDisabled())
    await page.keyboard.press('Escape')
    await open()
    await button('Connect OpenRouter').waitFor()
    await page.keyboard.press('Escape')
    if (width < 1100) await button('More').click()
    await page.getByRole('button', { name: /^Ask AI/ }).click()
    const panel = page.getByRole('dialog', { name: 'Architecture assistant' })
    await panel.getByLabel('Model', { exact: true }).selectOption('openai/gpt-5.3-codex')
    await panel.getByLabel('Your question').fill('What assumptions should we check?')
    const waiting = context.waitForEvent('page')
    await panel.getByText('Connect OpenRouter').click()
    const consent = await waiting
    await consent.waitForURL('https://openrouter.ai/auth?**')
    callback.searchParams.set('state', login.get('state'))
    await Promise.all([consent.waitForEvent('close'), consent.goto(callback.href, { waitUntil: 'commit' })])
    await panel.getByText('Disconnect').waitFor()
    await button('Send question').click()
    await panel.getByText(answer, { exact: true }).waitFor()
    assert.equal(await panel.locator('img').count(), 0)
    const asked = chats.at(-1).postDataJSON()
    assert.equal(asked.model, 'openai/gpt-5.3-codex')
    assert.deepEqual(JSON.parse(asked.messages[1].content), { question: 'What assumptions should we check?', context: '' })
    await button('End chat').click()
    await panel.waitFor({ state: 'detached' })
    assert.deepEqual(leaks, [])
    assert.deepEqual(errors, [])
    await context.close()
    console.log('Mock OpenRouter browser checks passed at ' + width + 'px')
  }
} finally {
  await browser.close()
  await server.close()
}
