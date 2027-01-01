import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { createRequire } from 'node:module'
import { chromium, webkit } from 'playwright'
const { Firestore } = createRequire(new URL('../server/package.json', import.meta.url))('@google-cloud/firestore')
assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? '', /^127\.0\.0\.1:\d+$/, 'Use the local Firestore emulator')
import { DOMAIN, FIRST, fixture, LINK, SERVICE, startService } from './smoke-discussion.mjs'
import { resumeIfLanded } from './smoke-landing.mjs'

// Real sockets and service with synthetic team accounts. No cloud credentials or deployment.
async function walk(engine) {
  const vite = await createServer({ plugins: [fixture], define: { 'import.meta.env.VITE_LIVE_SESSIONS': '"1"' },
    server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' })
  const browser = await engine.launch()
  const hubs = [], clients = []
  const errors = []
  try {
    await vite.listen()
    const url = vite.resolvedUrls.local[0]
    const { liveSessions } = await vite.ssrLoadModule('/server/src/live/liveHub.ts')
    const { firestoreLiveDb } = await vite.ssrLoadModule('/server/src/firestoreLiveDb.ts')
    const projectId = 'demo-live-' + crypto.randomUUID().slice(0, 8)
    function database(databaseId) {
      const client = new Firestore({ projectId, databaseId })
      clients.push(client)
      return firestoreLiveDb(client)
    }
    const { shareRecords } = await vite.ssrLoadModule('/server/src/shareRecords.ts')
    const linkDb = database('(default)')
    const records = shareRecords(linkDb, () => new Date())
    const verifyFirebase = async uid => ({
      uid, displayName: uid === 'ben' ? 'Ben' : uid === 'cat' ? 'Cat' : 'Ana', hd: DOMAIN, email: uid + '@' + DOMAIN, emailVerified: true, authTime: Date.now() / 1000, signInProvider: 'google.com',
    })
    for (let i = 0; i < 2; i++) {
      const links = database('(default)')
      hubs.push(liveSessions({ db: database('live-sessions'), control: true, linkDb: links,
        records: shareRecords(links, () => new Date()), verifyFirebase, allowedOrigins: new URL(url).origin }))
    }
    const liveStore = new Firestore({ projectId, databaseId: 'live-sessions' })
    clients.push(liveStore)
    let serial = 0
    vite.httpServer.prependListener('upgrade', (req, socket, head) => {
      if (!req.url.startsWith('/test-share/')) return
      req.url = req.url.slice('/test-share'.length)
      hubs[serial++ % 2].upgrade(req, socket, head)
    })
    const service = await startService(vite, FIRST, { RECORDS: records, LIVE: hubs[0], LIVE_SESSIONS: true, LIVE_CONTROL: true })
    await service.access('add-reader', 'cat')
    const attempts = []
    const session = async () => (await liveStore.collection('liveSessions').doc(LINK).get()).data()
    const person = async (uid, width, height) => {
      const page = await browser.newPage({ viewport: { width, height }, hasTouch: uid === 'ben' })
      await page.addInitScript(() => {
        window.receipts = []
        window.WebSocket = class extends WebSocket {
          constructor(...args) {
            super(...args)
            if (this.url.endsWith('/live')) this.addEventListener('message', event => {
              const { type, n, reason } = JSON.parse(event.data)
              if (type === 'ack' || type === 'refused') window.receipts.push({ type, n, reason })
            })
            if (this.url.endsWith('/live')) window.liveSocket = this
          }
          send(text) {
            if (this === window.liveSocket && JSON.parse(text).type === 'join') window.lastJoin = text
            if (this === window.liveSocket && JSON.parse(text).type === 'frame') {
              if (window.hold) { window.held = text; return }
              if (window.duplicate) { window.duplicate = false; window.duplicated = JSON.parse(text).n; super.send(text) }
            }
            super.send(text)
          }
        }
      })
      page.setDefaultTimeout(12000)
      page.on('pageerror', error => errors.push(error.message))
      await page.route('**/test-share/**', async route => {
        const req = route.request()
        const path = req.url().split('/test-share')[1]
        if (req.method() === 'PUT' && path.split('?')[0] === '/s/' + LINK) attempts.push(uid)
        const res = await service.request(SERVICE + path, {
          method: req.method(),
          headers: Object.fromEntries(Object.entries(req.headers()).filter(([k]) => ['authorization', 'content-type', 'if-match'].includes(k))),
          body: req.postData() ?? undefined,
        })
        await route.fulfill({ status: res.status, contentType: 'application/json', body: await res.text() })
      })
      let requestedLiveBar = false
      page.on('request', request => {
        if (new URL(request.url()).pathname.endsWith('/live/LiveBar.tsx')) requestedLiveBar = true
      })
      await page.goto(url + '?example=orders')
      await resumeIfLanded(page)
      await page.getByRole('button', { name: /^More/ }).first().waitFor()
      assert.equal(requestedLiveBar, false, 'A local drawing loaded live sessions before it had a team link')
      await page.evaluate(async name => {
        const { useDiagram } = await import('/src/state/store.ts')
        const { useDiagrams } = await import('/src/state/diagrams.ts')
        const model = useDiagram.getState().model
        const label = name === 'ana' ? 'Owner only' : name + ' only'
        useDiagram.setState({ model: { ...model, nodes: model.nodes.map((n, i) => i ? n :
          { ...n, externalLinks: [{ url: 'https://private.example/', label }] }) } })
        await useDiagrams.getState().save(true)
        window.discussionSmoke.signIn(name)
        window.discussionSmoke.cameFromLink()
      }, uid)
      return page
    }
    const owner = await person('ana', 1440, 900)
    const button = (page, name) => page.getByRole('button', { name, exact: true })
    const click = (page, name) => button(page, name).click()
    const see = (page, text) => page.getByText(text, { exact: false }).first().waitFor()
    const saved = page => page.evaluate(async () => {
      const { useDiagram } = await import('/src/state/store.ts')
      const { useDiagrams } = await import('/src/state/diagrams.ts')
      const { pageStorage, STORAGE_KEY } = await import('/src/io/storage.ts')
      useDiagrams.getState().flush()
      const { diagrams } = JSON.parse(pageStorage().getItem(STORAGE_KEY))
      return {
        count: window.discussionSmoke.countCopies(),
        model: useDiagram.getState().model,
        persisted: diagrams.map(({ id, model }) => ({ id, model })),
      }
    })
    const publish = page => page.evaluate(async id => {
      const { sendTeamShare } = await import('/src/io/teamPublish.ts')
      const { firebaseAuth } = await import('/src/io/firebaseAuth.ts')
      return sendTeamShare(id, { title: 'Orders', days: 30, note: '', summary: '', lastSeen: 1,
        expectedAudience: 'named', diagram: JSON.parse(window.discussionSmoke.sharedText()) }, await firebaseAuth().idToken())
    }, LINK)
    const start = async () => {
      await button(owner, 'Start live session').press('Enter')
      await button(owner, 'Start sharing live').press('Enter')
      await see(owner, 'You have control')
    }
    const privateField = async page => page.evaluate(async () => {
      const { useDiagram } = await import('/src/state/store.ts')
      return useDiagram.getState().model.nodes[0]?.externalLinks?.[0]?.label
    })
    await start()
    const ben = await person('ben', 390, 844)
    const cat = await person('cat', 1440, 900)
    const tab = await person('ben', 1440, 900)
    const all = [owner, ben, cat, tab]
    const before = await Promise.all(all.map(saved))
    for (const [i, label] of ['Owner only', 'ben only', 'cat only', 'ben only'].entries()) {
      assert.equal(before[i].model.nodes[0].externalLinks[0].label, label)
      assert(before[i].persisted.some(d => d.model.nodes[0]?.externalLinks?.[0]?.label === label), 'Missing private field on disk')
    }
    await tab.getByLabel('Show my profile name to everyone in this session').uncheck()
    for (const p of [ben, cat, tab]) {
      await click(p, 'Join live view')
      await button(p, 'Request control').waitFor()
    }
    await button(ben, 'Request control').press('Enter')
    await see(ben, 'Request pending')
    await click(cat, 'Request control')
    await see(cat, 'Request pending')
    await click(tab, 'Request control')
    await see(tab, 'Request unavailable')
    const label = async page => (await page.locator('.live-turn [role=status]').last().textContent()).match(/Guest \d+/)[0]
    const answer = (who, action) => click(owner.locator('.live-turn').filter({ hasText: who }).last(), action)
    const guest = await label(ben)
    await answer(await label(cat), 'Decline')
    await see(cat, 'Request declined')
    await answer(guest, 'Allow')
    await see(ben, 'You have control')
    for (const p of [owner, tab, cat]) {
      await see(p, guest + ' has control')
      assert.equal(await button(p, 'Add block').count(), 0)
      const main = p.locator('.live-view')
      await main.press('Delete')
      await main.press('Control+z')
      await main.evaluate(el => {
        const clipboardData = new DataTransfer()
        clipboardData.setData('text/plain', 'Do not insert')
        el.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true }))
      })
    }
    assert(await button(owner, 'End session').isDisabled())
    assert.deepEqual(attempts, [])
    assert.deepEqual(await publish(ben), { ok: false, reason: 'publish-access' })
    assert.deepEqual(attempts, ['ben'])
    assert.equal((await records.get(LINK)).version, 1)
    const count = page => page.locator('.live-view .react-flow__node').count()
    const initial = await count(owner)
    const drag = async page => {
      const block = page.locator('.live-view .react-flow__node').first()
      const start = await block.boundingBox()
      await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2)
      await page.mouse.down()
      await page.mouse.move(start.x + start.width / 2 + 60, start.y + start.height / 2 + 30, { steps: 6 })
      await page.mouse.up()
    }
    const first = owner.locator('.live-view .react-flow__node').first()
    const startStyle = await first.getAttribute('style')
    await drag(owner)
    assert.equal(await first.getAttribute('style'), startStyle)
    const view = p => p.locator('.live-view .react-flow__viewport').getAttribute('style')
    const zoom = await view(ben)
    await cat.locator('.live-view .react-flow__controls-zoomin').click()
    assert.equal(await view(ben), zoom)
    assert.equal(await owner.locator('.live-view').getByText('Owner only').count(), 0)
    await owner.getByText('2 viewing now', { exact: true }).click()
    await owner.locator('.live-viewers').getByText('1 viewing without a name').waitFor()
    assert.equal(await owner.locator('.live-viewers').getByText('Ben', { exact: true }).count(), 0)
    await owner.getByText('2 viewing now', { exact: true }).click()
    const previous = await session()
    await ben.evaluate(() => { window.duplicate = true })
    await click(ben, 'Add block')
    await ben.waitForFunction(() => window.duplicated && window.receipts.filter(m => m.n === window.duplicated).length >= 2)
    const duplicate = await ben.evaluate(() => window.receipts.filter(m => m.n === window.duplicated))
    assert.deepEqual(duplicate.map(m => m.reason ?? m.type), ['ack', 'stale'])
    const kept = await session()
    assert.equal(kept.n, previous.n + 1)
    assert.equal(kept.count, previous.count + 1)
    await ben.getByLabel('Block name', { exact: true }).fill('Live guest API')
    await click(ben, 'Rename')
    const shown = async (p, name) => p.locator('.live-view .react-flow__node').filter({ hasText: name }).first().waitFor()
    for (const p of all) await shown(p, 'Live guest API')
    const node = owner.locator('.live-view .react-flow__node').filter({ hasText: 'Live guest API' })
    const old = await node.getAttribute('style')
    await click(ben, 'Right')
    await owner.waitForFunction(style => [...document.querySelectorAll('.live-view .react-flow__node')].find(n => n.textContent.includes('Live guest API'))?.getAttribute('style') !== style, old)
    const edges = await owner.locator('.live-view .react-flow__edge').count()
    await ben.getByLabel('Connect to', { exact: true }).selectOption({ index: 1 })
    await click(ben, 'Connect')
    await owner.locator('.live-view .react-flow__edge').nth(edges).waitFor({ state: 'attached' })
    await click(ben, 'Add block')
    await click(ben, 'Delete block')
    await click(ben, 'Release control')
    await see(owner, 'You have control')
    assert.equal(await count(owner), initial + 1)
    await click(cat, 'Request control')
    await see(cat, 'Request pending')
    await answer(await label(cat), 'Allow')
    await see(cat, 'You have control')
    await cat.locator('.live-view .react-flow__controls-fitview').click()
    const beforeDrag = await first.getAttribute('style')
    await drag(cat)
    await owner.waitForFunction(old => document.querySelector('.live-view .react-flow__node').getAttribute('style') !== old, beforeDrag)
    await button(cat, 'Release control').click({ trial: true })
    await cat.evaluate(() => { window.hold = true })
    await click(cat, 'Add block')
    await cat.waitForFunction(() => !!window.held)
    await click(owner, 'Take back control')
    await see(cat, 'Unconfirmed edits')
    const reclaimed = await session()
    await cat.evaluate(() => { window.hold = false; window.liveSocket.send(window.held) })
    await cat.waitForFunction(() => window.receipts.some(m => m.n === JSON.parse(window.held).n && m.reason === 'control'))
    const afterDelay = await session()
    assert.equal(afterDelay.n, reclaimed.n)
    assert.equal(afterDelay.count, reclaimed.count)
    await see(owner, 'You have control')
    await click(owner, 'Add block')
    await owner.getByLabel('Block name', { exact: true }).fill('Owner final')
    await click(owner, 'Rename')
    for (const p of all) await shown(p, 'Owner final')
    await click(ben, 'Request control')
    await see(ben, 'Request pending')
    await answer(await label(ben), 'Allow')
    await see(ben, 'You have control')
    await ben.evaluate(() => window.liveSocket.close())
    await see(ben, 'Reconnecting')
    await shown(ben, 'Owner final')
    await see(owner, 'You have control')
    await button(ben, 'Request control').waitFor()
    await click(cat, 'Request control')
    await see(cat, 'Request pending')
    await answer(await label(cat), 'Allow')
    await see(cat, 'You have control')
    await service.access('remove-reader', 'cat')
    await see(cat, 'Access lost')
    await see(owner, 'You have control')
    assert.deepEqual(await Promise.all(all.map(saved)), before)
    await click(owner, 'End session')
    await see(ben, 'Live session ended')
    await click(owner, 'Keep edits in my copy')
    assert(JSON.stringify((await saved(owner)).model).includes('Live guest API'))
    assert(JSON.stringify((await saved(owner)).model).includes('Owner final'))
    assert.equal(await privateField(owner), 'Owner only')
    assert.deepEqual(attempts, ['ben'])
    assert.equal((await records.get(LINK)).version, 1)
    const published = await publish(owner)
    assert.equal(published.ok, true, JSON.stringify(published))
    const version = await records.get(LINK)
    assert.equal(version.version, 2)
    assert(version.diagramJson.includes('Live guest API'))
    assert(version.diagramJson.includes('Owner final'))
    assert(!version.diagramJson.includes('private.example'))
    // Compare the live editor with the same serialized bundle the owner publishes.
    const draft = await owner.evaluate(async diagramJson => {
      const { useDiagram } = await import('/src/state/store.ts')
      const { useDiagrams, publishBundleOf } = await import('/src/state/diagrams.ts')
      const { unpublishedChangesOf } = await import('/src/panels/unpublishedChanges.ts')
      const { id } = useDiagrams.getState()
      return unpublishedChangesOf({ diagramJson, includesEvidence: true },
        publishBundleOf(id, useDiagram.getState().model))
    }, version.diagramJson)
    assert.equal(draft, 0, 'Publishing kept live edits must clear the draft indicator')
    await start()
    const stale = await tab.evaluate(() => new Promise(resolve => {
      const old = new WebSocket(window.liveSocket.url)
      old.onopen = () => old.send(window.lastJoin)
      old.onmessage = () => resolve('unexpected delivery')
      old.onclose = event => resolve(event.code)
    }))
    assert.equal(stale, 4004)
    await click(ben, 'Dismiss')
    await click(ben, 'Join live view')
    await button(ben, 'Request control').waitFor()
    await owner.close()
    await see(ben, 'Live session ended')
    for (const p of [ben, cat, tab]) assert.deepEqual(await saved(p), before[all.indexOf(p)])
    assert.deepEqual(attempts, ['ben', 'ana'])
    assert.equal((await records.get(LINK)).version, 2)
    assert.deepEqual(errors, [])
    console.log(engine.name() + ' live control passed')
  } catch (error) {
    for (const context of browser.contexts()) for (const page of context.pages()) console.error((await page.locator('body').innerText()).slice(-380))
    console.error(errors)
    throw error
  } finally {
    await browser.close()
    for (const hub of hubs) await hub.close()
    for (const client of clients) await client.terminate()
    await vite.close()
  }
}
for (const engine of [chromium, webkit]) await walk(engine)
