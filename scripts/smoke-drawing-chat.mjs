// VITE_SHARE_SERVICE=https://mock.invalid npm run dev -- --port 5370
// No external service calls. Turnstile and both drawing responses are simulated.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const origin = 'http://localhost:5370'
const draft = {
  title: 'Payments', proposal: 'Store an order before charging.',
  blocks: [{ id: 'api', name: 'Orders', type: 'service' }, { id: 'db', name: 'Postgres', type: 'database' }],
  connections: [{ from: 'api', to: 'db', interaction: 'writes' }],
  questions: ['How should we handle retries?'],
}
const revision = {
  ...draft, title: 'Queued payments',
  blocks: [...draft.blocks, { id: 'jobs', name: 'Payment queue', type: 'queue' }],
  connections: [...draft.connections, { from: 'api', to: 'jobs', interaction: 'sends' }],
}
const browser = await chromium.launch()
try {
  for (const [width, height] of [[1360, 860], [390, 844], [320, 568], [844, 390], [900, 700], [1024, 768], [1600, 900]]) {
    const page = await browser.newPage({ viewport: { width, height }, isMobile: width < 900, hasTouch: width < 900 })
    page.setDefaultTimeout(10000)
    let offline = false
    let checks = 0
    const calls = []
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.route('**/*', async route => {
      const request = route.request()
      if (new URL(request.url()).origin === origin) return route.continue()
      if (request.url() !== 'https://mock.invalid/assistant/draw') return route.abort()
      const headers = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'Content-Type' }
      if (request.method() === 'OPTIONS') return route.fulfill({ headers })
      if (request.method() === 'GET') {
        checks++
        assert.equal(request.postData(), null)
        if (offline) return route.fulfill({ headers, status: 503 })
        return route.fulfill({ headers, json: { mode: 'temporary', enabled: true, turnstile: 'site' } })
      }
      calls.push(request.postDataJSON())
      if (calls.length === 3) return route.fulfill({ headers, status: 422 })
      if (calls.length > 3) return route.fulfill({ headers, status: 429 })
      return route.fulfill({ headers, json: { answer: JSON.stringify(calls.length === 1 ? draft : revision) } })
    })
    await page.addInitScript(() => {
      window.turnstile = {
        render(_, options) {
          if (options.action === 'drawing') {
            window.expireProof = options['expired-callback']
            options.callback('test-proof')
          }
          return 'widget'
        },
        remove() {},
      }
    })
    const panel = page.getByRole('dialog', { name: 'Drawing chat' })
    const click = name => panel.getByRole('button', { name, exact: true }).click()
    // Playwright clicks scroll automatically, so check discoverability first.
    const visibleAction = async name => {
      const button = panel.getByRole('button', { name, exact: true })
      await button.waitFor()
      await page.waitForFunction(el => {
        const rect = el.getBoundingClientRect()
        return [rect.top + 1, rect.bottom - 1].every(y => el.contains(document.elementFromPoint(rect.x + rect.width / 2, y)))
      }, await button.elementHandle())
    }
    const heading = name => panel.getByRole('heading', { name, exact: true })
    await page.goto(origin + '/?draw=1')
    await panel.locator('#draw-message').waitFor()
    if (width >= 900) {
      const right = await panel.boundingBox()
      const canvas = await page.locator('.app__canvas').boundingBox()
      assert(canvas.width > 0 && canvas.x + canvas.width <= right.x + 1)
    }
    const logo = panel.locator('header img')
    await logo.evaluate(img => img.decode())
    const logoTop = (await logo.boundingBox()).y
    assert(logoTop >= 0 && logoTop < height - 24)
    await visibleAction('Verify you’re human')
    await click('Verify you’re human')
    assert(await panel.getByRole('button', { name: 'Send message' }).isDisabled())
    await click('Cancel')
    const privacyText = await panel.locator('#draw-privacy').innerText()
    assert.match(privacyText, /OpenAI Responses/)
    assert.match(await panel.locator('#draw-privacy a').getAttribute('href') ?? '', /privacy\.html#drawing-chat$/)
    assert.doesNotMatch(privacyText, /cloudflare|gpt/i)
    await click('Preview a sample')
    await heading('Order receipts').waitFor()
    // The sample comes into view where it stands, and both ways to use it stay visible (#1408).
    await visibleAction('Continue in chat')
    await visibleAction('Hide sample')
    await panel.locator('.drawing-preview').evaluate(el => {
      const pane = el.closest('.drawing-history').getBoundingClientRect()
      if (el.getBoundingClientRect().top < pane.top - 1) throw new Error('the sample did not come into view')
    })
    const path = panel.locator('.draft-frame')
    assert.equal(await path.evaluate(el => el.scrollHeight <= el.clientHeight + 1), true)
    await panel.locator('.drawing-history').evaluate(el => { el.scrollTop = el.scrollHeight })
    assert.equal((await logo.boundingBox()).y, logoTop)
    await click('Hide sample')
    if (width === 1360 || width === 390) {
      // Opening a sample must leave the unsent brief with its original diagram.
      const original = await page.evaluate(async () => (await import('/src/state/diagrams.ts')).useDiagrams.getState().id)
      const box = panel.getByRole('textbox')
      await click('Preview a sample')
      if (width === 1360) {
        await page.evaluate(() => {
          const store = Storage.prototype.setItem
          Storage.prototype.setItem = function (key, value) {
            if (key.startsWith('sruja.drawing.v1.')) throw new Error('Storage full')
            store.call(this, key, value)
          }
          window.restoreStorage = () => { Storage.prototype.setItem = store }
        })
        await box.fill('Only in memory')
        await page.evaluate(() => {
          window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }))
          window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
        })
        await click('Open in Sruja')
        await panel.getByText(/Copy and clear your message/).waitFor()
        assert.equal(await box.inputValue(), 'Only in memory')
        await page.evaluate(() => window.restoreStorage())
      }
      await box.fill('Keep this unfinished brief')
      await click('Open in Sruja')
      await panel.waitFor({ state: 'hidden' })
      await page.goto(origin + '/?draw=1')
      await box.waitFor()
      assert.equal(await box.inputValue(), '')
      await page.goto(origin + '/?diagram=' + encodeURIComponent(original))
      // Drawing chat waits under More ways to start on the first screen, so the group opens first.
      const summary = page.locator('.canvas-empty summary')
      if (width < 900) await summary.tap()
      else await summary.click()
      await page.locator('.canvas-empty').getByRole('button', { name: 'Drawing chat', exact: true }).click()
      assert.equal(await box.inputValue(), 'Keep this unfinished brief')
      await box.fill('')
    }
    assert.equal(calls.length, 0)
    await click('Try a store prompt')
    assert.equal(await panel.getByText('Try a store prompt').count(), 0)
    await click('Verify you’re human')
    await visibleAction('Send message')
    await page.evaluate(() => window.expireProof())
    await panel.locator('button:disabled', { hasText: 'Send message' }).waitFor()
    await click('Cancel')
    await click('Verify you’re human')
    assert.equal(calls.length, 0)
    await click('Send message')
    await heading('Payments').waitFor()
    await visibleAction('Open in Sruja')
    assert(!calls[0].previous)
    if (width === 1360 || width === 390) {
      await page.reload()
      await heading('Payments').waitFor()
      await visibleAction('Verify you’re human')
      assert.equal(calls.length, 1)
      assert(!await page.evaluate(() => JSON.stringify(sessionStorage).includes('test-proof')))
    }
    await click('Minimize')
    if (width === 390) await page.reload()
    await page.click('#drawing-toggle')
    await heading('Payments').waitFor()
    await page.fill('#draw-message', 'Add a queue')
    await click('Verify you’re human')
    await click('Send message')
    await heading('Queued payments').waitFor()
    assert.deepEqual(calls[1].previous.blocks, draft.blocks)
    assert.deepEqual(calls[1].previous.questions, draft.questions)
    await page.fill('#draw-message', 'Write a novel')
    await click('Verify you’re human')
    await click('Send message')
    await panel.getByRole('alert').filter({ hasText: 'only draw or revise' }).waitFor()
    assert(await heading('Queued payments').isVisible())
    await page.fill('#draw-message', 'Add a cache')
    await click('Verify you’re human')
    await click('Send message')
    await panel.getByRole('alert').filter({ hasText: 'limit' }).waitFor()
    assert(await heading('Queued payments').isVisible())
    await click('Undo last turn')
    await heading('Payments').waitFor()
    if (width === 1360) await page.reload()
    await click('Redo')
    await heading('Queued payments').waitFor()
    await click('Undo last turn')
    await heading('Payments').waitFor()
    assert.equal(calls.length, 4)
    await click('Open in Sruja')
    await page.waitForFunction(() => JSON.parse(localStorage.sruja || 'null')?.diagrams.some(d => d.name === 'Payments'))
    await panel.waitFor({ state: 'hidden' })
    if (width === 390 || width === 1360) {
      offline = true
      if (width === 390) await page.goto(origin + '/?draw=1')
      else await page.click('#drawing-toggle')
      await visibleAction('Send message')
      const box = panel.getByRole('textbox')
      await box.fill('Draw a store with a payments API')
      assert(await panel.getByRole('button', { name: 'Send message' }).isDisabled())
      await click('Minimize')
      await page.click('#drawing-toggle')
      assert.equal(await box.inputValue(), 'Draw a store with a payments API')
      assert.equal(await panel.getByRole('img').count(), 0)
      const before = checks
      await visibleAction('Retry')
      await click('Retry')
      await visibleAction('Retry')
      assert.equal(checks, before + 1)
      offline = false
      await click('Retry')
      await visibleAction('Verify you’re human')
      assert.equal(checks, before + 2)
      assert.equal(await box.inputValue(), 'Draw a store with a payments API')
      assert.equal(calls.length, 4)
    }
    assert.deepEqual(errors, [])
    await page.close()
  }
  for (const width of [390, 1360]) {
    const page = await browser.newPage({ viewport: { width, height: 840 }, isMobile: width < 900, hasTouch: width < 900 })
    page.setDefaultTimeout(9000)
    const posts = []
    const unexpected = []
    let expectGuest = false
    const leakedAuthAfterSignOut = []
    await page.route('**/*', async route => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.origin === origin) return route.continue()
      if (url.hostname === 'challenges.cloudflare.com') unexpected.push('challenge')
      if (url.href !== 'https://mock.invalid/assistant/draw') return route.abort()
      const headers = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'Content-Type, Authorization' }
      if (request.method() === 'OPTIONS') return route.fulfill({ headers })
      const authHeader = request.headers().authorization
      if (expectGuest) {
        if (authHeader) leakedAuthAfterSignOut.push(authHeader)
        return route.fulfill({ headers, json: { mode: 'temporary', enabled: true, turnstile: 'site' } })
      }
      if (authHeader !== 'Bearer test-session') unexpected.push('identity')
      if (request.method() === 'GET') return route.fulfill({ headers, json: { mode: 'signed-in', enabled: true, limit: 100 } })
      posts.push(request.postDataJSON())
      return route.fulfill({ headers, json: { answer: JSON.stringify(draft) } })
    })
    await page.route('**/src/io/firebaseAuth.ts*', async route => {
      const response = await route.fetch()
      const body = await response.text() + `
        const testMember = {uid:"user",email:null,hd:"sruja.ai"}
        const otherMember = {uid:"bob",email:null,hd:"sruja.ai"}
        let current = sessionStorage.delayLogin ? null : testMember
        const listeners = new Set()
        const broadcast = () => {
          who = current
          for (const hear of listeners) hear(current)
          for (const hear of heard) hear(current)
        }
        window.finishLogin = () => {
          current = testMember
          delete sessionStorage.delayLogin
          broadcast()
        }
        window.mockAuthEvent = next => {
          current = next
          broadcast()
        }
        window.failNextSignOut = false
        api = {available:true, current:()=>current, whenChanged:hear=>{
          listeners.add(hear)
          return ()=>listeners.delete(hear)
        }, signOut: async () => {
          if (window.failNextSignOut) { window.failNextSignOut = false; throw new Error('sign-out failed') }
          current = null
          broadcast()
        }, idToken:async()=>"test-session"}
      `
      await route.fulfill({ response, body })
    })
    await page.goto(origin + '/?draw=1')
    const panel = page.getByRole('dialog', { name: 'Drawing chat' })
    await panel.getByText('Up to 100 messages a day').waitFor()
    assert.equal(await panel.getByText('Verify you’re human').count(), 0)
    await panel.getByRole('textbox').fill('Draw a payment service')
    if (width === 1360) await panel.getByRole('textbox').press('Control+Enter')
    else await panel.getByRole('button', { name: 'Send message' }).tap()
    await panel.getByRole('heading', { name: 'Payments' }).waitFor()
    assert.deepEqual(posts, [{ message: 'Draw a payment service', approved: true }])
    await panel.getByRole('textbox').fill('Add a worker')
    if (width === 1360) await page.goto(origin + '/')
    else await page.reload()
    await panel.getByRole('heading', { name: 'Payments' }).waitFor()
    assert.equal(await panel.getByRole('textbox').inputValue(), 'Add a worker')
    assert.equal(posts.length, 1)
    assert(!await page.evaluate(() => JSON.stringify(sessionStorage).includes('test-session')))
    await page.evaluate(() => {
      localStorage.setItem('sruja:auth:signed-in', '1')
      sessionStorage.delayLogin = '1'
    })
    await page.reload()
    await panel.getByText('Checking sign-in…').waitFor()
    const end = panel.getByRole('button', { name: 'End chat' })
    const locked = await end.isDisabled()
    await page.evaluate(() => window.finishLogin())
    const box = panel.getByRole('textbox')
    await box.waitFor()
    assert.equal(await box.inputValue(), 'Add a worker')
    assert(await end.isEnabled())

    // Hold the debounce so a slow CI machine also switches before the write.
    const originalId = await page.evaluate(async () => {
      const { useDiagrams } = await import('/src/state/diagrams.ts')
      window.switchDiagram = id => useDiagrams.setState({ id })
      const schedule = window.setTimeout.bind(window)
      window.setTimeout = (fn, ms, ...args) => schedule(fn, ms === 180 ? 10000 : ms, ...args)
      return useDiagrams.getState().id
    })
    await box.fill('Keep this edit')
    await page.evaluate(() => window.switchDiagram('other'))
    await panel.getByRole('textbox', { name: 'What should we draw?' }).waitFor()
    assert.equal(await box.inputValue(), '')
    await page.evaluate(id => window.switchDiagram(id), originalId)
    await panel.getByRole('heading', { name: 'Payments' }).waitFor()
    assert.deepEqual({ locked, message: await box.inputValue() }, { locked: true, message: 'Keep this edit' })
    await box.fill('Clear this pending edit')
    await panel.getByRole('button', { name: 'End chat' }).click()
    await page.reload()
    await page.locator('.topbar').waitFor()
    assert.equal(await panel.count(), 0)
    await page.goto(origin + '/?draw=1')
    await panel.getByText('Up to 100 messages a day').waitFor()
    assert.equal(await panel.getByRole('textbox').inputValue(), '')
    assert.equal(await panel.getByRole('heading', { name: 'Payments' }).count(), 0)

    // Verify clearing across diagrams on sign-out and cross-tab account switch (preserving guest, other accounts, diagrams and unrelated storage).
    await page.evaluate(() => {
      const sampleDraft = { title: 'Payments', proposal: 'Store first', blocks: [{ id: 'a', name: 'A', type: 'service' }, { id: 'b', name: 'B', type: 'database' }], connections: [{ from: 'a', to: 'b', interaction: 'writes' }] }
      const entry = message => JSON.stringify({ message, turns: [{ message: 'Brief', draft: sampleDraft }], undone: [{ message: 'Undone', draft: sampleDraft }] })
      sessionStorage.setItem('sruja.drawing.v1.' + JSON.stringify(['d1', 'user sruja.ai']), entry('Alice d1'))
      sessionStorage.setItem('sruja.drawing.v1.' + JSON.stringify(['d2', 'user sruja.ai']), entry('Alice d2'))
      sessionStorage.setItem('sruja.drawing.v1.' + JSON.stringify(['d1', 'bob sruja.ai']), entry('Bob d1'))
      sessionStorage.setItem('sruja.drawing.v1.' + JSON.stringify(['d1', null]), entry('Guest d1'))
      sessionStorage.setItem('unrelated-chat-test', 'keep')
    })
    const diagramBefore = await page.evaluate(() => localStorage.getItem('sruja'))
    // Failed sign-out must NOT clear Alice's chats.
    await page.evaluate(async () => {
      window.failNextSignOut = true
      const { firebaseAuth } = await import('/src/io/firebaseAuth.ts')
      await firebaseAuth().signOut().catch(() => {})
    })
    assert.equal(await page.evaluate(() => sessionStorage.getItem('sruja.drawing.v1.' + JSON.stringify(['d1', 'user sruja.ai'])) !== null), true)

    // Pending debounced write while minimized must NOT restore cleared data after cross-tab sign-out.
    await panel.getByRole('textbox').fill('Pending unsent Alice text')
    await panel.getByRole('button', { name: 'Minimize' }).click()
    expectGuest = true
    await page.evaluate(() => window.mockAuthEvent(null))
    await page.waitForTimeout(250)
    const afterSignOut = await page.evaluate(() => ({
      aliceKeys: Object.keys(sessionStorage).filter(k => k.startsWith('sruja.drawing.v1.') && k.includes('user sruja.ai')),
      bobKept: sessionStorage.getItem('sruja.drawing.v1.' + JSON.stringify(['d1', 'bob sruja.ai'])) !== null,
      guestKept: sessionStorage.getItem('sruja.drawing.v1.' + JSON.stringify(['d1', null])) !== null,
      unrelatedKept: sessionStorage.getItem('unrelated-chat-test'),
      diagramKept: localStorage.getItem('sruja'),
    }))
    assert.deepEqual(afterSignOut.aliceKeys, [])
    assert.equal(afterSignOut.bobKept, true)
    assert.equal(afterSignOut.guestKept, true)
    assert.equal(afterSignOut.unrelatedKept, 'keep')
    assert.equal(afterSignOut.diagramKept, diagramBefore)
    assert.deepEqual(leakedAuthAfterSignOut, [])

    // Account switch while panel is closed must clear departing signed-in account across all diagrams.
    await page.click('#drawing-toggle')
    await panel.getByRole('button', { name: 'End chat' }).click()
    await panel.waitFor({ state: 'hidden' })
    assert.equal(await panel.count(), 0)
    expectGuest = false
    await page.evaluate(() => {
      window.mockAuthEvent({ uid: 'user', email: null, hd: 'sruja.ai' })
      sessionStorage.setItem('sruja.drawing.v1.' + JSON.stringify(['closed1', 'user sruja.ai']), JSON.stringify({ message: 'Closed 1', turns: [], undone: [] }))
      sessionStorage.setItem('sruja.drawing.v1.' + JSON.stringify(['closed2', 'user sruja.ai']), JSON.stringify({ message: 'Closed 2', turns: [], undone: [] }))
    })
    await page.evaluate(() => window.mockAuthEvent({ uid: 'bob', email: null, hd: 'sruja.ai' }))
    const afterSwitch = await page.evaluate(() => ({
      aliceKeys: Object.keys(sessionStorage).filter(k => k.startsWith('sruja.drawing.v1.') && k.includes('user sruja.ai')),
      bobKept: sessionStorage.getItem('sruja.drawing.v1.' + JSON.stringify(['d1', 'bob sruja.ai'])) !== null,
      guestKept: sessionStorage.getItem('sruja.drawing.v1.' + JSON.stringify(['d1', null])) !== null,
    }))
    assert.deepEqual(afterSwitch.aliceKeys, [])
    assert.equal(afterSwitch.bobKept, true)
    assert.equal(afterSwitch.guestKept, true)

    // Blocked storage removal while panel is closed must still toast immediately via the root listener.
    expectGuest = true
    await page.evaluate(() => {
      sessionStorage.setItem('sruja.drawing.v1.' + JSON.stringify(['blocked', 'bob sruja.ai']), JSON.stringify({ message: 'Blocked', turns: [], undone: [] }))
      const origRemove = sessionStorage.removeItem.bind(sessionStorage)
      window.__origRemove = origRemove
      sessionStorage.removeItem = () => { throw new Error('blocked') }
      window.mockAuthEvent(null)
    })
    await page.getByText('Could not clear chat storage. Close this tab to finish.').waitFor()
    assert.equal(await panel.count(), 0)

    assert.deepEqual(unexpected, [])
    await page.close()
  }
} finally {
  await browser.close()
}
