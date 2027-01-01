// Run against VITE_SHARE_SERVICE=https://share.example npm run dev -- --port 5288.
// Exercise the real consent, token exchange, server and editor with in-memory storage
// and a test Turnstile provider. No requests go to the production share service.
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { VERSION_HEADER } from '../src/io/shareProtocol.ts'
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
await db.collection('mcpPolicies').doc('example.org').set({
  access: 'delegated', decisions: true, proposals: true, generation: 'first', admins: ['admin'],
})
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
/** Opens a consent page whose person check answers only when told to, even after it was taken off the page. */
const openPendingCheck = async (context, state) => {
  const page = await context.newPage()
  const sessions = []
  page.on('request', request => { if (request.method() === 'POST' && request.url().startsWith(issuer + '/mcp/temporary')) sessions.push(request.url()) })
  await page.route('https://challenges.cloudflare.com/**', route => route.fulfill({
    contentType: 'application/javascript', body: 'window.proofs=[];window.turnstile={render(el,o){window.proofs.push(()=>o.callback("test"));return "id"},remove(){}}',
  }))
  await page.clock.install()
  await page.goto(url + '/?mcp=1#' + new URLSearchParams({ ...Object.fromEntries(params), state }))
  const start = async () => {
    const before = await page.evaluate(() => window.proofs?.length ?? 0)
    await page.getByText('Allow and try with samples').click()
    await page.waitForFunction(count => window.proofs?.length > count, before)
  }
  const answersAreIgnored = async () => {
    await page.evaluate(() => window.proofs.forEach(prove => prove()))
    await page.evaluate(() => new Promise(done => { const { port1, port2 } = new MessageChannel(); port1.onmessage = done; port2.postMessage(0) }))
    assert.deepEqual(sessions, [])
    assert.match(page.url(), /mcp=1/)
  }
  return { page, start, answersAreIgnored }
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
    let offset = 0
    await context.route(issuer + '/**', async route => {
      const request = route.request()
      const response = await answer(new Request(request.url(), {
        method: request.method(), headers: { ...request.headers(), origin: editor }, body: request.postData(),
      }), env, () => Date.now() + offset)
      await route.fulfill({ status: response.status, headers: { ...Object.fromEntries(response.headers), 'access-control-allow-origin': url }, body: await response.text() })
    })
    await context.route('https://challenges.cloudflare.com/**', route => route.fulfill({
      contentType: 'application/javascript', body: 'window.turnstile={render(el,o){o.callback("test");return "id"},remove(){}}',
    }))
    await context.route(callback + '**', route => route.fulfill({ body: 'Connected' }))
    const setup = await context.newPage()
    await setup.goto(url + '/?mcp=1#setup')
    await setup.locator('#mcp-assistant').selectOption('Claude Code')
    await setup.locator('code').filter({ hasText: /^claude mcp login sruja$/ }).waitFor()
    await setup.screenshot({ path: '/tmp/sruja-setup-' + width + '.png', fullPage: true })
    const stale = await context.newPage()
    await stale.clock.install()
    await stale.goto(url + '/?mcp=1#' + new URLSearchParams({ ...Object.fromEntries(params), state: 'earlier' }))
    await stale.getByText('Allow and try with samples').waitFor()
    await stale.clock.fastForward(91000)
    await stale.getByText('Is your tool still waiting for this request?').waitFor()
    // A person check that answers after a pause, Cancel or Deny must not connect.
    const checking = await openPendingCheck(context, 'pending')
    await checking.start()
    await checking.page.getByText('Cancel', { exact: true }).click()
    await checking.answersAreIgnored()
    await checking.start()
    await checking.page.clock.fastForward(91000)
    await checking.page.getByText('Is your tool still waiting for this request?').waitFor()
    await checking.answersAreIgnored()
    await checking.page.getByText('My tool is still waiting').click()
    await checking.start()
    await checking.page.getByText('Deny', { exact: true }).click()
    await checking.page.getByText('Request denied').waitFor()
    await checking.answersAreIgnored()
    await checking.page.close()
    assert.equal(await stale.getByText('Allow and try with samples').isVisible(), false)
    await stale.getByText('My tool is still waiting').click()
    await stale.getByText('Allow and try with samples').click()
    await stale.waitForURL(callback + '**')
    // Simulate a listener that disappeared before exchanging the code.
    await setup.getByText(/Waiting for the tool to finish/).waitFor()
    assert.equal(await setup.getByText(/Temporary session active/).count(), 0)
    await stale.close()
    offset = 61000
    await setup.getByText(/previous session expired/).waitFor()
    offset = 0
    const page = await context.newPage()
    page.on('pageerror', error => console.error(error.message))
    await page.goto(url + '/?mcp=1#' + params)
    await page.getByText(/read two sample diagrams and create up to three private drafts/).waitFor()
    await page.getByText('Allow and try with samples').click()
    await page.waitForURL(callback + '**')
    const { access_token } = await client('/mcp/token', new URLSearchParams({
      grant_type: 'authorization_code', code: new URL(page.url()).searchParams.get('code'), code_verifier: verifier,
      client_id: params.get('client_id'), redirect_uri: callback, resource: issuer + '/mcp',
    }), { 'Content-Type': 'application/x-www-form-urlencoded' })
    assert.ok(access_token)
    await setup.getByText(/Temporary session active until/).waitFor()
    await setup.close()
    const response = await client('/mcp', JSON.stringify({
      jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'draw_diagram', arguments: proposal },
    }), { 'Content-Type': 'application/json', Authorization: 'Bearer ' + access_token })
    const link = response.result.content[0].text.split(' ').at(-1).replace(editor, url)
    const other = await browser.newPage()
    await other.goto(link)
    await other.getByText(/This draft is unavailable/).waitFor({ timeout: 6000 })
    await other.close()
    const preview = await context.newPage()
    await preview.addInitScript(() => localStorage.setItem('sruja:review-marks', 'on'))
    await preview.goto(link)
    await preview.getByRole('button', { name: 'Zoom in' }).click()
    assert.ok(await preview.locator('.draft-frame').evaluate(el => el.scrollWidth > el.clientWidth))
    await preview.getByRole('button', { name: 'Fit diagram' }).click()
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
    assert.equal(await preview.locator('.block__fact-assumed, .link__fact-assumed').count(), 0)
    assert.equal(await preview.evaluate(() => localStorage.getItem('sruja:review-marks')), 'on')
    await preview.reload()
    await preview.locator('.react-flow__node').filter({ hasText: 'Receipts' }).first().waitFor()
    const kept = await preview.evaluate(() => localStorage.getItem('sruja'))
    assert.equal(kept.includes('Can a duplicate receipt be delivered?'), width !== 390)
    await preview.close()
    const invoke = async (name, input) => (await client('/mcp', JSON.stringify({
      jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name, arguments: input },
    }), { 'Content-Type': 'application/json', Authorization: 'Bearer ' + access_token })).result.content[0].text
    const graph = JSON.parse(await invoke('read_diagram', {}))
    assert.equal(graph.name, 'Checkout')
    const change = await invoke('propose_change', {
      title: 'Add receipts', proposal: 'Queue receipts', baseRevision: graph.baseRevision,
      addBlocks: [{ id: 'queue', type: 'queue', name: 'Sample receipts' }],
      addConnections: [{ id: 'send', from: 'orders', to: 'queue', interaction: 'sends' }], removeConnections: [],
    })
    const review = await context.newPage()
    await review.goto(change.split(' ').at(-1).replace(editor, url))
    await review.getByRole('button', { name: 'Open as a copy' }).click()
    const resume = review.getByRole('button', { name: 'Resume diagram' })
    const queue = review.locator('.react-flow__node').filter({ hasText: 'Sample receipts' }).first()
    await resume.or(queue).first().waitFor()
    if (await resume.isVisible()) await resume.click()
    await queue.waitFor()
    await review.close()
    assert.deepEqual(JSON.parse(await invoke('read_diagram', {})), graph)
    console.log('Temporary session, profile isolation, import and reload passed at width', width)
    await checkChanges(context, width)
    await context.close()
  }
} finally {
  globalThis.fetch = original
  await browser.close()
}

async function checkChanges(context, width) {
  const user = { uid: 'review' + width, email: 'review@example.org', hd: 'example.org' }
  env.verifyFirebase = async uid => ({ uid, hd: user.hd, signInProvider: 'google.com', authTime: Math.floor(Date.now() / 1000) })
  env.SHARES = { head: async () => null }
  const link = 'link' + String(width).padStart(12, '0')
  const partner = 'team' + String(width).padStart(12, '0')
  const diagram = {
    linkedSystems: [{ block: 'mail', link: partner, target: { block: 'inbox' } }],
    version: 1, dismissed: [], packs: [{ id: 'core', version: '1.0.0' }],
    nodes: [{ id: 'orders', type: 'service', name: 'Orders', props: {} }, { id: 'mail', type: 'job', name: 'Email worker', props: {} }],
    decisions: [{ id: 'delivery', status: 'accepted', target: 'orders', statement: 'Avoid synchronous receipt delivery.' },
      { id: 'internal', status: 'accepted', target: 'diagram', statement: 'Private decision' }],
    edges: [{ id: 'old', from: 'orders', to: 'mail', props: { interaction: 'call', call: 'sync' } }],
    layout: { orders: { x: 0, y: 0, w: 200, h: 80 }, mail: { x: 600, y: 0, w: 200, h: 80 } },
  }
  const publish = async version => answer(new Request(issuer + '/s/' + link, {
    method: 'PUT', body: JSON.stringify({ title: 'Orders', days: 30, diagram }),
    headers: { Origin: editor, Authorization: 'Bearer ' + user.uid, 'Content-Type': 'application/json',
      ...(version && { [VERSION_HEADER]: String(version) }) },
  }), env)
  assert.equal((await publish()).status, 201)
  const other = { ...diagram, linkedSystems: [], decisions: [], nodes: [{ id: 'inbox', type: 'queue', name: 'Inbox', props: {} }], edges: [] }
  const headers = { Origin: editor, Authorization: 'Bearer partner', 'Content-Type': 'application/json' }
  assert.equal((await answer(new Request(issuer + '/s/' + partner, {
    method: 'PUT', body: JSON.stringify({ title: 'Messaging', days: 30, diagram: other }), headers,
  }), env)).status, 201)
  assert.equal((await answer(new Request(issuer + '/s/' + partner + '/listing', { method: 'PUT', headers }), env)).status, 200)
  await context.route('**/src/io/firebaseAuth.ts*', async route => {
    const response = await route.fetch()
    const body = (await response.text()) + '\nconst testUser = ' + JSON.stringify(user) +
      '; api = {available:true, current:()=>testUser, whenChanged:()=>()=>{}, idToken:async()=>testUser.uid};'
    await route.fulfill({ response, body })
  })
  const page = await context.newPage()
  page.on('pageerror', error => console.error(error.message))
  const owner = user.uid
  user.uid = 'admin'
  await page.goto(url + '/?mcp=1')
  await page.locator('#mcp-policy-access').selectOption('readers')
  if (width === 1280) await page.locator('#mcp-policy-access').locator('..').locator('..').screenshot({ path: '/tmp/workspace-policy.png' })
  await page.getByText('Review and save').click()
  await page.getByText('Confirm and save').click()
  await page.getByText(/Workspace policy saved/).waitFor()
  await page.locator('#mcp-policy-access').selectOption('delegated')
  await page.getByText('Review and save').click()
  await page.getByText('Confirm and save').click()
  await page.getByText(/Workspace policy saved/).waitFor()
  user.uid = 'partner'
  await page.reload()
  await page.locator('#mcp-owner-link').selectOption(partner)
  await page.locator('#mcp-owner-diagram').selectOption('0')
  await page.getByText('Allow all current readers to connect this version').click()
  await page.getByText('Readers can now connect this diagram.').waitFor()
  user.uid = owner
  // Closing the samples ends their person check, so it cannot replace a choice made below it.
  await page.evaluate(() => localStorage.clear())
  const samples = await openPendingCheck(context, 'samples')
  await samples.page.getByText('Use samples instead').click()
  await samples.start()
  assert.equal(await samples.page.locator('#allow-drafts').isVisible(), false)
  // Answer inside the closing click, before the page has redrawn.
  await samples.page.evaluate(() => window.addEventListener('click', () => window.proofs.forEach(prove => prove()), { once: true }))
  await samples.page.getByText('Use samples instead').click()
  await samples.page.getByText('Checking that you are a person…').waitFor({ state: 'detached' })
  await samples.page.locator('#allow-drafts').check()
  await samples.answersAreIgnored()
  await samples.page.close()
  await page.goto(url + '/?mcp=1&connect=1#' + params)
  await page.locator('#allow-drafts').check()
  const draftsOnly = page.getByText('No diagram is selected.')
  await draftsOnly.waitFor()
  await page.locator('#mcp-link').selectOption(link)
  await draftsOnly.waitFor({ state: 'detached' })
  await page.getByText('More options').click()
  const decision = page.getByRole('checkbox', { name: /Avoid synchronous/ })
  assert.equal(await decision.isChecked(), false)
  await decision.check()
  await page.getByText('Add related diagram').click()
  // Closing More options drops the unfinished diagram, which would otherwise keep Allow off.
  await page.getByText('More options').click()
  await page.getByRole('button', { name: 'Allow reading and drafts · 1 decision' }).and(page.locator(':enabled')).waitFor()
  await page.getByText('More options').click()
  await page.getByText('Add related diagram').click()
  await page.locator('#mcp-related-link').selectOption(partner)
  await page.locator('#mcp-related-diagram').selectOption('0')
  await page.getByText('Add diagram', { exact: true }).click()
  await page.getByText(/Reader access shares blocks/).waitFor()
  await page.getByText('Allow reading and drafts · 2 diagrams · 1 decision').click()
  await page.waitForURL(callback + '**')
  const token = await client('/mcp/token', new URLSearchParams({
    grant_type: 'authorization_code', code: new URL(page.url()).searchParams.get('code'), code_verifier: verifier,
    client_id: params.get('client_id'), redirect_uri: callback, resource: issuer + '/mcp',
  }), { 'Content-Type': 'application/x-www-form-urlencoded' })
  const tool = async (name, input) => (await client('/mcp', JSON.stringify({
    jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: input },
  }), { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token.access_token })).result.content[0].text
  const graph = JSON.parse(await tool('read_diagram', { focusBlock: 'orders' }))
  assert.deepEqual(graph.decisions, [{ target: 'orders', statement: diagram.decisions[0].statement }])
  const architecture = JSON.parse(await tool('architecture_context', { diagram: 'd0', focusBlock: 'orders' }))
  assert.ok(architecture.items.some(item => item.diagram === 'd1' && item.id === 'inbox' && item.hops === 2))
  const response = await tool('propose_change', {
    title: 'Queue order receipts', proposal: 'Keep checkout responsive when email delivery slows down.',
    sources: ['orders.ts:30'], baseRevision: graph.baseRevision, questions: ['Could retries send duplicate receipts?'],
    addBlocks: [{ id: 'events', name: 'Receipts', type: 'queue' }],
    addConnections: [{ id: 'send', from: 'orders', to: 'events', interaction: 'sends' },
      { id: 'take', from: 'events', to: 'mail', interaction: 'takes' }], removeConnections: ['old'],
  })
  const reviewUrl = response.split(' ').at(-1).replace(editor, url)
  await page.goto(reviewUrl)
  await page.getByText('Open as a copy').waitFor()
  await page.getByRole('checkbox', { name: /Remove/ }).uncheck()
  await page.getByText('Open as a copy').waitFor()
  await page.screenshot({ path: '/tmp/sruja-changes-' + width + '.png' })
  const downloading = page.waitForEvent('download')
  await page.getByText('Download JSON').click()
  const copy = JSON.parse(await readFile(await (await downloading).path(), 'utf8'))
  assert.deepEqual(copy.edges.map(e => e.id), ['old', 'send', 'take'])
  assert.equal(copy.decisions.length, 2)
  assert.equal(copy.teamContext, true)
  const opened = await context.newPage()
  await opened.goto(reviewUrl)
  await opened.getByText('Open as a copy').click()
  const showDiagram = async () => {
    const resume = opened.getByRole('button', { name: 'Resume diagram' })
    const node = opened.locator('.react-flow__node').filter({ hasText: 'Receipts' }).first()
    await resume.or(node).first().waitFor()
    if (await resume.isVisible()) await resume.click()
    await node.waitFor()
  }
  await showDiagram()
  await opened.reload()
  await showDiagram()
  await opened.locator('.react-flow__node').filter({ hasText: 'AI proposal for' }).first().waitFor()
  await opened.close()
  const drawing = await context.newPage()
  await drawing.goto((await tool('draw_diagram', proposal)).split(' ').at(-1).replace(editor, url))
  await drawing.getByText('Download JSON').waitFor()
  assert.equal((await publish(1)).status, 200)
  await drawing.getByText('Download JSON').click()
  await drawing.getByText(/Could not verify team access/).waitFor()
  await drawing.close()
  await page.getByText('Open as a copy').click()
  await page.getByText(/Could not verify the original/).waitFor()
  console.log('Decision consent, partial edits, export and stale publication protection passed at width', width)
}
