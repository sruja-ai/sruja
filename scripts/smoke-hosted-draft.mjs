// Run against VITE_SHARE_SERVICE=https://share.example npm run dev -- --port 5288.
// Exercise the real consent, token exchange, server and editor with in-memory storage
// and a test Turnstile provider. No requests go to the production share service.
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { answer } from '../server/src/service.ts'
import { aFakeDb } from '../server/test/shareDb.ts'
import { shareRecords } from '../server/src/shareRecords.ts'
import { mcp } from '../server/src/mcp/endpoint.ts'
import { digest, editor } from '../server/src/mcp/oauth.ts'

const issuer = 'https://share.example'
const url = 'http://localhost:5288'
const db = aFakeDb()
const env = {
  MCP: { db, issuer, handle: mcp }, ALLOWED_ORIGINS: editor, RECORDS: shareRecords(db, () => new Date()),
  clientAddress: () => '192.0.2.1', TURNSTILE_SITE_KEY: 'test', TURNSTILE_SECRET_KEY: 'test',
  UPLOADS: { limit: async () => ({ success: true }) },
}
const browser = await chromium.launch()
const callback = 'http://127.0.0.1:4567/callback'
const verifier = 'a'.repeat(43)
const params = new URLSearchParams({
  redirect_uri: callback, client_id: digest('sruja-client:' + callback), state: 'test', resource: issuer + '/mcp',
  response_type: 'code', code_challenge: digest(verifier), code_challenge_method: 'S256',
})
const client = async (path, body, headers) => (await answer(new Request(issuer + path, { method: 'POST', body, headers }), env)).json()
const proposal = {
  title: 'Receipt delivery', proposal: 'Keep the checkout fast when email is unavailable.',
  blocks: [{ id: 'api', name: 'Orders', type: 'service', docsUrl: 'https://docs.example/orders', source: 'orders.ts:30' }, { id: 'queue', name: 'Receipts', type: 'queue' }],
  checks: [{ blockType: 'queue', incoming: 'sends', question: 'Can a duplicate receipt be delivered?', why: 'The publisher may retry.' }],
  connections: [{ from: 'api', to: 'queue', interaction: 'sends', label: 'Send receipt' }],
}
const original = globalThis.fetch
try {
  globalThis.fetch = async address => {
    assert.equal(address, 'https://challenges.cloudflare.com/turnstile/v0/siteverify')
    return Response.json({ success: true, hostname: 'app.sruja.ai', action: 'mcp_temporary' })
  }
  for (const width of [1280, 390]) {
    const context = await browser.newContext({ viewport: { width, height: 900 } })
    context.setDefaultTimeout(9000)
    await context.route(issuer + '/**', async route => {
      const request = route.request()
      const response = await answer(new Request(request.url(), {
        method: request.method(), headers: { ...request.headers(), origin: editor }, body: request.postData(),
      }), env)
      await route.fulfill({ status: response.status, headers: { ...Object.fromEntries(response.headers), 'access-control-allow-origin': url }, body: await response.text() })
    })
    await context.route('https://challenges.cloudflare.com/**', route => route.fulfill({
      contentType: 'application/javascript', body: 'window.turnstile={render(el,o){o.callback("test");return "id"},remove(){}}',
    }))
    await context.route(callback + '**', route => route.fulfill({ body: 'Connected' }))
    const page = await context.newPage()
    page.on('pageerror', error => console.error(error.message))
    await page.goto(url + '/?mcp=1#' + params)
    await page.getByText('Verify with Cloudflare').click()
    await page.getByText('Start a temporary session').click()
    await page.waitForURL(callback + '**')
    const { access_token } = await client('/mcp/token', new URLSearchParams({
      grant_type: 'authorization_code', code: new URL(page.url()).searchParams.get('code'), code_verifier: verifier,
      client_id: params.get('client_id'), redirect_uri: callback, resource: issuer + '/mcp',
    }), { 'Content-Type': 'application/x-www-form-urlencoded' })
    assert.ok(access_token)
    const response = await client('/mcp', JSON.stringify({
      jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'draw_diagram', arguments: proposal },
    }), { 'Content-Type': 'application/json', Authorization: 'Bearer ' + access_token })
    const link = response.result.content[0].text.split(' ').at(-1).replace(editor, url)
    const other = await browser.newPage()
    await other.goto(link)
    await other.getByText(/This draft is unavailable/).waitFor({ timeout: 6000 })
    await other.close()
    const preview = await context.newPage()
    await preview.goto(link)
    await preview.getByText(proposal.title).waitFor()
    assert.equal(new URL(preview.url()).hash, '')
    const question = preview.getByRole('checkbox', { name: /duplicate receipt/ })
    assert.equal(await question.isChecked(), true)
    if (width === 390) await question.uncheck()
    await preview.screenshot({ path: '/tmp/sruja-temporary-' + width + '.png' })
    await preview.getByText(/Review sources and links/).click()
    await preview.getByText('orders.ts:30').waitFor()
    const downloading = preview.waitForEvent('download')
    await preview.getByText('Download JSON').click()
    const download = await downloading
    const file = JSON.parse(await readFile(await download.path(), 'utf8'))
    assert.equal(file.nodes[0].externalLinks[0].url, proposal.blocks[0].docsUrl)
    assert.equal(file.nodes[0].evidence[''].reviewHistory[0].source, 'orders.ts:30')
    assert.equal(!!file.policies?.length, width !== 390)
    assert.equal(await preview.evaluate(() => localStorage.getItem('sruja')), null)
    await preview.getByText('Open in Sruja').click()
    await preview.locator('.react-flow__node').filter({ hasText: 'Orders' }).first().waitFor()
    await preview.reload()
    await preview.locator('.react-flow__node').filter({ hasText: 'Receipts' }).first().waitFor()
    const kept = await preview.evaluate(() => localStorage.getItem('sruja'))
    assert.equal(kept.includes('Can a duplicate receipt be delivered?'), width !== 390)
    console.log('Temporary session, profile isolation, import and reload passed at width', width)
    await context.close()
  }
} finally {
  globalThis.fetch = original
  await browser.close()
}
