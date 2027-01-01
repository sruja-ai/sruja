// VITE_SHARE_SERVICE=https://share.example npm run dev -- --port 5288
// All non-local requests are intercepted. No credentials or billable calls.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
const browser = await chromium.launch()
try {
  for (const width of [1600, 1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } })
    const posts = []
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.setDefaultTimeout(7000)
    const headers = { 'access-control-allow-origin': 'http://localhost:5288', 'access-control-allow-headers': 'Content-Type', 'access-control-allow-methods': 'POST' }
    await page.route('**/*', async route => {
      const r = route.request()
      const target = new URL(r.url())
      if (target.origin === 'http://localhost:5288') return route.continue()
      if (target.origin === 'https://challenges.cloudflare.com') return route.fulfill({
        contentType: 'application/javascript', body: 'window.turnstile={render(el,o){o.callback("example");return "id"},remove(){}}',
      })
      if (target.href !== 'https://share.example/assistant') return route.abort()
      if (r.method() === 'OPTIONS') return route.fulfill({ headers })
      if (r.method() === 'GET') return route.fulfill({ headers, json: {
        providers: [{ id: 'anthropic', model: 'example' }, { id: 'openai', model: 'test' }], mode: 'temporary', turnstile: 'test',
      } })
      const post = r.postDataJSON()
      posts.push(post)
      const answer = post.intent === 'ask' ? 'Review retries before shipping.' : JSON.stringify({
        title: 'Payment proposal', proposal: 'Decouple receipts.',
        blocks: [{ id: 'api', name: 'Payments', type: 'service' }, { id: 'jobs', name: 'Receipts queue', type: 'queue' }],
        connections: [{ from: 'api', to: 'jobs', interaction: 'sends' }],
      })
      return route.fulfill({ headers, json: { answer } })
    })
    const button = name => page.getByRole('button', { name, exact: true })
    const panel = page.getByRole('dialog', { name: 'Architecture assistant' })
    const open = async label => {
      if (width < 1600) await button('More').click()
      await page.getByRole('button', { name: new RegExp('^' + label) }).click()
      await panel.waitFor()
    }
    await page.goto('http://localhost:5288/')
    await page.locator('#empty-add-block').click()
    await page.locator('#quick-add-name').fill('Orders')
    await page.locator('#quick-add-name').press('Enter')
    await page.locator('.react-flow__node').first().waitFor()
    await open('Ask AI')
    const question = panel.locator('textarea')
    await question.pressSequentially('T')
    await question.press('ControlOrMeta+z')
    assert.equal(await question.inputValue(), '')
    assert.equal(await page.locator('.react-flow__node').count(), 1)
    await question.fill('What could fail?')
    await panel.getByLabel('Diagram context').selectOption('diagram')
    assert.equal(posts.length, 0)
    await panel.getByText(/1\. "Orders"/).waitFor()
    await page.screenshot({ path: '/tmp/assistant-' + width + '.png' })
    await button('Verify with Cloudflare').click()
    await button('Send question').click()
    await panel.getByText('Review retries before shipping.').waitFor()
    assert.equal(posts.length, 1)
    assert.equal(posts[0].context, 'Current diagram\n1. "Orders" ("unclassified")')
    // Opening the sample hands the focus to its named region, on the phone's modal too (#1408).
    await button('Try sample draft').click()
    await panel.getByText('Sample proposal · no AI request').waitFor()
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Sample proposal')
    await button('Hide sample').click()
    await button('Minimize').click()
    await open('Resume AI')
    await panel.getByText('Review retries before shipping.').waitFor()
    await button('Draft a diagram').click()
    await panel.locator('textarea').fill('Design the queue')
    await panel.getByLabel('Include the last question and answer').check()
    await button('Verify with Cloudflare').click()
    await button('Generate proposal').click()
    await panel.getByText('Payment proposal').waitFor()
    assert.equal(posts.length, 2)
    assert.match(posts[1].context, /Review retries/)
    assert.equal(await page.locator('.react-flow__node').count(), 1)
    assert.equal(await panel.evaluate(el => el.scrollWidth <= el.clientWidth), true)
    // Typing a follow-up beside the proposal must not yank the view back to the proposal (#1408).
    await panel.locator('textarea').evaluate(node => node.scrollIntoView({ block: 'center' }))
    const steady = await panel.locator('.assistant__body').evaluate(node => node.scrollTop)
    await panel.locator('textarea').pressSequentially('and a fallback?')
    assert.equal(await panel.locator('textarea').inputValue(), 'and a fallback?')
    assert.equal(await page.evaluate(() => document.activeElement?.tagName), 'TEXTAREA')
    const pulled = await panel.locator('.assistant__body').evaluate((node, before) => Math.abs(node.scrollTop - before), steady)
    assert.ok(pulled < 10, 'typing pulled the panel ' + pulled + 'px back to the proposal')
    await panel.locator('textarea').fill('')
    await button('Open in Sruja').click()
    await page.locator('.react-flow__node').filter({ hasText: 'Receipts queue' }).waitFor()
    await page.reload()
    await page.locator('.react-flow__node').filter({ hasText: 'Receipts queue' }).waitFor()
    assert.deepEqual(errors, [])
    console.log('Assistant chat, follow-up, review and separate import passed at', width)
    await page.evaluate(async () => {
      const { useDiagrams } = await import('/src/state/diagrams.ts')
      const { setOrigin } = await import('/src/state/teamLinks.ts')
      setOrigin(useDiagrams.getState().id, { share: 'a'.repeat(16), version: 1 })
    })
    await open('Ask AI')
    await panel.getByText(/Team-linked diagrams/).waitFor()
    await button('End chat').click()
    await page.route('**/src/io/firebaseAuth.ts*', async route => {
      const response = await route.fetch()
      const body = await response.text() + '\nconst testUser = {uid:"user",email:"user@example.org",hd:"example.org"}; api = {available:true,current:()=>testUser,whenChanged:()=>()=>{},idToken:async()=>testUser.uid};'
      await route.fulfill({ response, body })
    })
    await page.route('https://share.example/assistant', route => route.fulfill({
      headers: { ...headers, 'access-control-allow-headers': 'Authorization' }, json: { mode: 'workspace', providers: [] },
    }))
    await page.reload()
    await open('Ask AI')
    await panel.getByText(/No model is enabled/).waitFor()
    assert.equal(await button('Connect OpenRouter').count(), 0)
    await button('End chat').click()
    assert.deepEqual(errors, [])
    console.log('Team and Workspace restrictions passed at', width)
    await page.close()
  }
} finally { await browser.close() }
