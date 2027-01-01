// Two independent browser profiles, real share routes and isolated test accounts.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { answer } from '../server/src/service.ts'
import { aFakeDb } from '../server/test/shareDb.ts'

const vite = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false } })
await vite.listen()
const url = vite.resolvedUrls.local[0]
const browser = await chromium.launch()
const errors = []
const service = {
  PLAN_DB: aFakeDb(), ALLOWED_ORIGINS: new URL(url).origin, clientAddress: () => '192.0.2.1',
  verifyFirebase: async uid => ({ uid, personalGoogle: true, authTime: Date.now() / 1000, signInProvider: 'google.com' }),
}
let writes = 0
let stale = 0
async function device(width, uid, saved) {
  const page = await browser.newPage({ viewport: { width, height: 844 }, hasTouch: width < 500, reducedMotion: 'reduce' })
  page.setDefaultTimeout(12000)
  page.on('pageerror', e => errors.push(e.message))
  // Hold one outgoing autosave until the other device commits. Polling cannot erase the race.
  let held
  let offline = false
  const holdSave = async (edit, concurrent) => {
    const gate = Promise.withResolvers()
    held = gate
    try {
      const request = page.waitForRequest(req => req.method() === 'PUT' && new URL(req.url()).pathname.startsWith('/plans/'))
      await Promise.all([request, edit()])
      await concurrent()
    } finally {
      gate.resolve()
    }
  }
  await page.route(/\/plans(?:\/[^/]+)?$/, async route => {
    const request = route.request()
    if (offline) return route.abort('internetdisconnected')
    if (request.method() === 'PUT') {
      writes++
      const gate = held
      held = undefined
      if (gate) await gate.promise
    }
    const reply = await answer(new Request(request.url(), {
      method: request.method(), headers: { ...request.headers(), origin: new URL(url).origin }, body: request.postData(),
    }), service)
    if (request.method() === 'PUT' && reply.status === 409) stale++
    await route.fulfill({ status: reply.status, body: await reply.text(), contentType: 'application/json' })
  })
  if (saved) await page.addInitScript(s => { if (!localStorage.sruja) localStorage.sruja = JSON.stringify(s) }, saved)
  await page.goto(url)
  const mockSession = id => page.evaluate(async uid => {
    const { firebaseAuthIs } = await import('/src/io/firebaseAuth.ts')
    const { shareServiceIs } = await import('/src/io/shareRequest.ts')
    shareServiceIs(location.origin)
    let user = { uid, email: uid + '@example.org', personalGoogle: true }
    const listeners = new Set()
    const auth = { available: true, current: () => user, idToken: async () => user?.uid ?? null, whenChanged: fn => {
      listeners.add(fn)
      fn(user)
      return () => listeners.delete(fn)
    } }
    firebaseAuthIs(auth)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.copied = text } } })
    window.identify = id => {
      user = id ? { uid: id, email: id + '@example.org', personalGoogle: true } : null
      firebaseAuthIs(auth)
      for (const fn of listeners) fn(user)
    }
  }, id)
  await mockSession(uid)
  const d = page.getByRole('dialog', { name: 'Compare designs' })
  const compare = async () => {
    await page.getByRole('button', { name: 'Changes', exact: true }).first().click()
    await page.getByRole('button', { name: /^Current vs target/ }).first().click()
    await d.waitFor()
  }
  await compare()
  const click = locator => width < 500 ? locator.tap() : locator.click()
  const button = name => click(d.getByRole('button', { name, exact: true }))
  const status = d.locator('select[name="change-status"]').first()
  const open = async () => {
    await button('Open account plans')
    await click(d.locator('.account-plan'))
    await d.getByText(/Account plan ·/).waitFor()
  }
  const check = async () => {
    assert.ok(await d.evaluate(el => [el, ...el.querySelectorAll('.target-picker,.target-plan,.target-tools,.dialog__body')]
      .every(e => e.scrollWidth <= e.clientWidth + 1)))
    if (process.env.PLAN_SHOTS) await page.screenshot({ path: process.env.PLAN_SHOTS + '/sync-' + width + '.png' })
  }
  const second = d.locator('select[name="change-status"]').nth(1)
  const focus = () => page.evaluate(() => window.dispatchEvent(new Event('focus')))
  return { page, d, button, status, second, open, check, holdSave, focus, mockSession, compare, disconnect: value => { offline = value } }
}
try {
  const fixture = await browser.newPage()
  await fixture.goto(url + '?example=sruja&review=1')
  await fixture.waitForFunction(() => JSON.parse(localStorage.sruja || '{}').diagrams?.length === 4)
  const saved = await fixture.evaluate(() => JSON.parse(localStorage.sruja))
  const root = saved.diagrams.find(d => d.id === saved.open)
  const model = structuredClone(root.model)
  model.nodes.push({ id: 'q1', name: 'Notification queue', type: 'queue', props: {} })
  model.layout.q1 = { x: 0, y: 750, w: 200, h: 64 }
  model.nodes.push({ id: 'q2', name: 'Retry queue', type: 'queue', props: {} })
  model.layout.q2 = { x: 240, y: 750, w: 200, h: 64 }
  const name = 'Notification delivery proposal'
  saved.systems.future = { ...saved.systems[root.systemId], id: 'future', name, rootDiagramId: 'future', lastOpenedDiagramId: 'future' }
  saved.diagrams.push({ ...root, id: 'future', name, model, systemId: 'future', parent: null })
  await fixture.close()
  const a = await device(1440, 'owner', saved)
  await a.d.getByLabel('Target diagram', { exact: true }).selectOption('future')
  await a.d.getByLabel('Show implementation status').check()
  await a.page.evaluate(() => window.identify(null))
  await a.d.getByText('Sync across devices').waitFor()
  await a.status.selectOption('Planned')
  await a.page.evaluate(() => window.identify('owner'))
  await a.d.getByText('owner@example.org').waitFor()
  assert.equal(await a.status.inputValue(), 'Planned')
  await a.button('Save plan')
  await a.d.getByText('Sync across devices').click()
  assert.equal(writes, 0)
  await a.button('Create account plan')
  await a.d.getByText(/Account plan ·/).waitFor()
  await a.check()
  const b = await device(390, 'owner')
  await b.open()
  assert.equal(await b.status.inputValue(), 'Planned')
  // Neither device clicks Save. Both independent changes should survive the stale write.
  await a.holdSave(() => a.second.selectOption('Planned'), async () => {
    await b.status.selectOption('In progress')
    await b.d.getByText('Plan history (2)').waitFor()
  })
  await a.d.getByText('Plan history (3)').waitFor()
  assert.equal(stale, 1)
  assert.equal(await a.status.inputValue(), 'In progress')
  assert.equal(await a.second.inputValue(), 'Planned')
  await b.focus()
  await b.d.getByText('Plan history (3)').waitFor()
  assert.equal(await b.second.inputValue(), 'Planned')
  await b.check()
  b.disconnect(true)
  await b.focus()
  await b.d.getByText(/Sync paused/).waitFor()
  b.disconnect(false)
  await b.button('Retry sync')
  await b.d.getByText(/Sync paused/).waitFor({ state: 'hidden' })

  // A competing change to the same row must wait for an explicit decision.
  await a.holdSave(async () => {
    await a.status.selectOption('Built')
    await a.d.getByLabel('Show implementation status').uncheck()
  }, async () => {
    await b.status.selectOption('Needs improvement')
    await b.button('Sync progress')
    await b.d.getByText('Plan history (4)').waitFor()
  })
  await a.d.getByText(/Another device changed this status/).waitFor()
  assert.equal(stale, 2)
  await a.button('Copy plan')
  assert.match(await a.page.evaluate(() => window.copied), /Implementation · Built/)
  await a.d.getByLabel('Show implementation status').check()
  assert.equal(await a.status.inputValue(), 'Built')
  await a.d.getByRole('button', { name: 'Use account', exact: true }).waitFor()
  if (process.env.PLAN_SHOTS) await a.page.screenshot({ path: process.env.PLAN_SHOTS + '/conflict-1440.png' })
  await a.button('Keep mine')
  await a.button('Apply choices')
  await a.d.getByText('Plan history (5)').waitFor()
  await b.focus()
  await b.d.getByText('Plan history (5)').waitFor()
  assert.equal(await b.status.inputValue(), 'Built')
  assert.equal(await b.second.inputValue(), 'Planned')
  await a.button('Back to local plans')
  await a.open()
  assert.equal(await a.status.inputValue(), 'Built')
  // Offline selections can be edited again. An interrupted cleanup must never resurrect an undone status.
  await a.page.evaluate(() => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
    const remove = IDBObjectStore.prototype.delete
    IDBObjectStore.prototype.delete = function (key) {
      if (key[0] === 'offlineProgress') {
        IDBObjectStore.prototype.delete = remove
        this.transaction.abort()
        return
      }
      return remove.call(this, key)
    }
  })
  await a.second.selectOption('Deprecated')
  await a.d.getByText(/Saved on this device/).waitFor()
  await a.second.selectOption('Planned')
  await a.d.getByText(/Could not update offline storage/).waitFor()
  const undone = await a.page.evaluate(async () => {
    const { progressScope } = await import('/src/io/progressJournal.ts')
    const { queuedProgress } = await import('/src/io/offlineProgress.ts')
    const [row] = await queuedProgress(progressScope('owner'))
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
    return row.items[1].status
  })
  assert.equal(undone, 'Planned')
  // Leave and reload after a failed PUT. The comparison must stay closed throughout recovery.
  a.disconnect(true)
  const failedSave = a.page.waitForEvent('requestfailed', req =>
    req.method() === 'PUT' && new URL(req.url()).pathname.startsWith('/plans/'))
  await a.second.selectOption('In progress')
  await failedSave
  await a.d.getByText(/Saved on this device/).waitFor()
  assert.equal(await a.second.inputValue(), 'In progress')
  await a.page.keyboard.press('Escape')
  await a.d.waitFor({ state: 'hidden' })
  // An unrelated damaged row must not hide or block a valid pending edit.
  await a.page.evaluate(async () => {
    const { progressScope } = await import('/src/io/progressJournal.ts')
    const { localHistoryTransaction } = await import('/src/io/localVersions.ts')
    await localHistoryTransaction('readwrite', store =>
      store.put({ invalid: true }, ['offlineProgress', progressScope('owner'), crypto.randomUUID()]))
  })
  await a.compare()
  await a.d.getByText(/Pending edits on this device/).click()
  await a.d.getByText(/Some device edits could not be read/).waitFor()
  await a.button('Copy edits')
  assert.match(await a.page.evaluate(() => window.copied), /Retry queue · In progress/)
  if (process.env.PLAN_SHOTS) await a.page.screenshot({ path: process.env.PLAN_SHOTS + '/pending-1440.png' })
  await a.page.keyboard.press('Escape')
  await a.page.reload()

  // Another account on the same browser must not replay the owner's queued write or query its plan.
  const connection = async online => {
    a.disconnect(!online)
    await a.page.evaluate(connected => {
      Object.defineProperty(navigator, 'onLine', { configurable: true, value: connected })
      window.dispatchEvent(new Event(connected ? 'online' : 'offline'))
    }, online)
  }
  const accesses = []
  a.page.on('request', request => {
    if (new URL(request.url()).pathname.startsWith('/plans/')) {
      accesses.push(request.headers().authorization)
    }
  })
  const beforeReconnect = writes
  await connection(false)
  await a.mockSession('other')
  await connection(true)
  const unchanged = b.page.waitForResponse(res => new URL(res.url()).pathname === '/plans' && res.ok())
  await b.focus()
  await unchanged
  await b.d.getByText('Plan history (5)').waitFor()
  assert.equal(await b.second.inputValue(), 'Planned')
  assert.equal(writes, beforeReconnect)

  await connection(false)
  await a.page.evaluate(() => window.identify('owner'))
  const replay = a.page.waitForResponse(res =>
    res.request().method() === 'PUT' && new URL(res.url()).pathname.startsWith('/plans/') && res.ok())
  await connection(true)
  await replay
  assert.ok(!await a.d.isVisible())
  assert.ok(accesses.length && accesses.every(auth => auth === 'Bearer owner'))
  await b.focus()
  await b.d.getByText('Plan history (6)').waitFor()
  assert.equal(await b.second.inputValue(), 'In progress')
  assert.equal(writes, beforeReconnect + 1)
  await a.compare()
  await a.open()
  await a.d.getByText('Plan history (6)').waitFor()
  assert.equal(await a.second.inputValue(), 'In progress')
  await b.holdSave(() => b.second.selectOption('Deprecated'), async () => {
    await a.second.selectOption('Built')
    await a.d.getByText('Plan history (7)').waitFor()
  })
  await b.d.getByText(/Another device changed this status/).waitFor()
  if (process.env.PLAN_SHOTS) await b.page.screenshot({ path: process.env.PLAN_SHOTS + '/conflict-390.png' })
  const beforeResolution = writes
  await b.button('Use account')
  await b.button('Apply choices')
  await b.d.getByText('Plan history (7)').waitFor()
  assert.equal(await b.second.inputValue(), 'Built')
  assert.equal(writes, beforeResolution)
  const c = await device(320, 'other')
  await c.button('Open account plans')
  await c.d.getByText(/No account plans yet/).waitFor()
  await a.button('Back to local plans')
  await a.page.keyboard.press('Escape')
  await a.page.evaluate(() => {
    const library = JSON.parse(localStorage.sruja)
    library.diagrams.find(item => item.id === 'future').model.nodes.at(-1).name = 'Revised queue'
    localStorage.sruja = JSON.stringify(library)
  })
  await a.page.getByRole('button', { name: 'Changes', exact: true }).first().click()
  await a.page.getByRole('button', { name: /^Current vs target/ }).first().click()
  await a.d.getByText(/A diagram changed/).waitFor()
  await a.button('Save progress')
  await a.d.getByText('Sync across devices').click()
  await a.button('Find existing plan')
  await a.d.getByLabel('Destination').selectOption({ index: 1 })
  await b.holdSave(() => b.status.selectOption('Planned'), async () => {
    await a.button('Update account plan')
    await a.d.getByText('Plan history (8)').waitFor()
  })
  await b.d.getByText('Account diagrams changed').waitFor()
  assert.equal(await b.status.inputValue(), 'Planned')
  await b.button('Discard edits and review latest')
  await b.d.getByText('Revised queue', { exact: true }).waitFor()
  await b.d.getByText('Plan history (8)').click()
  assert.equal(await b.d.getByText(/Planned → In progress/).count(), 2)
  const broken = await answer(new Request(url + 'plans/' + crypto.randomUUID(), {
    method: 'PUT', headers: { Authorization: 'Bearer other', 'Content-Type': 'application/json' },
    body: JSON.stringify({ version: null, name: 'Unknown format', text: '{"version":2}' }),
  }), service)
  assert.ok(broken.ok)
  await c.button('Hide account plans')
  await c.button('Open account plans')
  await c.d.locator('.account-plan').tap()
  await c.button('Delete unopened plan')
  await c.button('Cancel')
  await c.button('Delete unopened plan')
  await c.button('Remove account plan')
  await c.d.getByText(/No account plans yet/).waitFor()
  await b.page.evaluate(() => window.identify('other'))
  await b.d.getByText('other@example.org').waitFor()
  assert.equal(await b.d.getByText(/Notification queue/).count(), 0)
  assert.ok(!await b.page.evaluate(() => localStorage.sruja?.includes('Notification queue')))
  await b.page.evaluate(() => window.identify('owner'))
  await b.d.getByText('owner@example.org').waitFor()
  await b.open()
  await a.d.getByText('Plan history (8)').click()
  await a.button('Delete from account')
  await a.button('Remove account plan')
  await a.d.getByText(/Saved locally/).waitFor()
  await b.focus()
  await b.d.getByText(/This account plan is unavailable/).waitFor()
  await b.d.getByLabel('Show implementation status').check()
  assert.ok(await b.status.isDisabled())
  await a.d.getByText('Plan history (2)').waitFor()
  await a.button('Open account plans')
  await a.d.getByText(/No account plans yet/).waitFor()
  assert.deepEqual(errors, [])
  console.log('Offline reload and account-scoped reconnect, automatic sync, disjoint merge, conflict resolution, focus refresh, revisions and account isolation passed')
} finally {
  await browser.close()
  await vite.close()
}
