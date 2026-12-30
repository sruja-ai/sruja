import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { chromium, webkit } from 'playwright'
import { DOMAIN, FIRST, fixture, LINK, SERVICE, startService } from './smoke-discussion.mjs'
import { resumeIfLanded } from './smoke-landing.mjs'

// Real sockets and service with synthetic team accounts. No cloud credentials or deployment.
async function walk(engine) {
  const vite = await createServer({ plugins: [fixture], define: { 'import.meta.env.VITE_LIVE_SESSIONS': '"1"' },
    server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' })
  const browser = await engine.launch()
  let hub
  const errors = []
  try {
    await vite.listen()
    const url = vite.resolvedUrls.local[0]
    const { liveSessions } = await vite.ssrLoadModule('/server/src/live/liveHub.ts')
    const { aFakeDb } = await vite.ssrLoadModule('/server/test/shareDb.ts')
    const { shareRecords } = await vite.ssrLoadModule('/server/src/shareRecords.ts')
    const linkDb = aFakeDb()
    const records = shareRecords(linkDb, () => new Date())
    const verifyFirebase = async uid => ({
      uid, displayName: uid === 'ben' ? 'Ben' : 'Ana', hd: DOMAIN, email: uid + '@' + DOMAIN, emailVerified: true, authTime: Date.now() / 1000, signInProvider: 'google.com',
    })
    hub = liveSessions({ db: aFakeDb(), linkDb, records, verifyFirebase, allowedOrigins: new URL(url).origin })
    vite.httpServer.prependListener('upgrade', (req, socket, head) => {
      if (!req.url.startsWith('/test-share/')) return
      req.url = req.url.slice('/test-share'.length)
      hub.upgrade(req, socket, head)
    })
    const service = await startService(vite, FIRST, { RECORDS: records, LIVE: hub, LIVE_SESSIONS: true })
    const person = async (uid, width, height) => {
      const page = await browser.newPage({ viewport: { width, height }, hasTouch: uid === 'ben' })
      page.setDefaultTimeout(12000)
      page.on('pageerror', error => errors.push(error.message))
      await page.route('**/test-share/**', async route => {
        const req = route.request()
        const path = req.url().split('/test-share')[1]
        const res = await service.request(SERVICE + path, { method: req.method(), headers: { Authorization: req.headers().authorization ?? '' } })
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
      await page.evaluate(name => {
        window.discussionSmoke.signIn(name)
        window.discussionSmoke.cameFromLink()
      }, uid)
      return page
    }
    const owner = await person('ana', 1440, 900)
    const button = (page, name) => page.getByRole('button', { name, exact: true })
    await button(owner, 'Start live session').press('Enter')
    assert.equal(hub.size(), 0)
    await button(owner, 'Start sharing live').press('Enter')
    await owner.getByText('Sharing unpublished changes', { exact: false }).waitFor()
    const reader = await person('ben', 1440, 900)
    const saved = () => reader.evaluate(() => [window.discussionSmoke.countCopies(), window.discussionSmoke.sharedText()])
    await reader.evaluate(async () => {
      const { useDiagram } = await import('/src/state/store.ts')
      const { useUi } = await import('/src/state/ui.ts')
      const id = useDiagram.getState().addBlock('service', { x: 10, y: 50 })
      useUi.getState().select({ nodes: [id] }, { keepTab: true })
    })
    const before = await saved()
    assert.equal(await button(reader, 'Start live session').count(), 0)
    await reader.getByLabel('Show my profile name to everyone in this session').check()
    await button(reader, 'Join live view').tap()
    await owner.getByText('1 viewing now', { exact: true }).click()
    await owner.locator('.live-viewers').getByText('Ben', { exact: true }).waitFor()
    await reader.getByText('1 viewing now', { exact: true }).click()
    await reader.locator('.live-viewers').getByText('Ben', { exact: true }).waitFor()
    await reader.getByText('1 viewing now', { exact: true }).click()
    const workspace = reader.getByRole('main', { name: 'Live view' })
    await workspace.getByRole('combobox', { name: 'Inspect', exact: true }).waitFor()
    assert.equal(await reader.getByRole('dialog').count(), 0)
    assert.equal(await reader.getByRole('main').count(), 1)
    assert.equal(await reader.locator('.app__body > .live-view').count(), 1)
    const fitted = async () => {
      await reader.waitForFunction(() => {
        const canvas = document.querySelector('.live-view__canvas')
        const box = canvas?.getBoundingClientRect()
        const nodes = [...canvas?.querySelectorAll('.react-flow__node') ?? []]
        return box && nodes.length > 0 && nodes.every(node => {
          const r = node.getBoundingClientRect()
          return r.width > 0 && r.height > 0 && getComputedStyle(node).visibility === 'visible' &&
            r.left >= box.left && r.right <= box.right && r.top >= box.top && r.bottom <= box.bottom
        })
      }, undefined, { timeout: 4000 })
    }
    const shift = async amount => owner.evaluate(async offset => {
      const { useDiagram } = await import('/src/state/store.ts')
      const { model } = useDiagram.getState()
      const layout = Object.fromEntries(Object.entries(model.layout).map(([id, pos]) => [id, { ...pos, x: pos.x + offset }]))
      useDiagram.setState({ model: { ...model, layout } })
    }, amount)
    await fitted()
    await workspace.locator('mask#live-link-words rect[fill="black"]').first().waitFor({ state: 'attached' })
    await workspace.locator('g[mask="url(#live-link-words)"] .link').first().waitFor({ state: 'attached' })
    const art = await workspace.locator('marker[id], pattern[id]').evaluateAll(elements =>
      elements.map(el => [el.tagName, document.getElementById(el.id) === el]))
    assert(art.some(([tag]) => tag === 'marker') && art.some(([tag]) => tag === 'pattern'))
    assert(art.every(([, unique]) => unique), 'Live arrowheads and dots must resolve inside the live drawing')
    const first = workspace.locator('.react-flow__node').first()
    const original = await first.evaluate(node => node.style.transform)
    await shift(10000)
    await reader.waitForFunction(old => document.querySelector('.live-view .react-flow__node')?.style.transform !== old, original)
    await fitted()
    await shift(-10000)
    await reader.waitForFunction(old => document.querySelector('.live-view .react-flow__node')?.style.transform === old, original)
    await fitted()
    for (const [width, height] of [[1440, 900], [390, 844]]) {
      await reader.setViewportSize({ width, height })
      await fitted()
      await workspace.locator('.block__icon svg').first().waitFor()
      await workspace.locator('.finding__question').first().waitFor()
      const panel = await workspace.locator('.live-view__details').boundingBox()
      const drawing = await workspace.locator('.live-view__canvas').boundingBox()
      assert(drawing.width > width * 0.6 && drawing.height > height * 0.5)
      assert(panel.x >= drawing.x + drawing.width || panel.y >= drawing.y + drawing.height)
      const rect = await workspace.boundingBox()
      assert.equal(rect.width, width)
      assert.equal(rect.height, height)
      await button(reader, 'Hide inspector').click()
      await fitted()
      const area = await workspace.locator('.live-view__canvas').boundingBox()
      assert(area.width > width * 0.9 && area.height > height * 0.75)
      await button(reader, 'Show inspector').click()
      await fitted()
    }
    await reader.setViewportSize({ width: 1440, height: 900 })
    await fitted()
    await workspace.locator('.react-flow__node').first().press('ArrowRight')
    await workspace.press('ArrowDown')
    // Even a focus loss between live updates must leave the local selection alone.
    await reader.evaluate(() => document.activeElement.blur())
    await reader.keyboard.press('Delete')
    await workspace.press('Backspace')
    await workspace.waitFor()
    assert.deepEqual(await saved(), before)
    await workspace.pressSequentially('api')
    await reader.keyboard.press('Enter')
    assert.deepEqual(await saved(), before)
    await workspace.press('Meta+z')
    await workspace.press('Control+z')
    await workspace.evaluate(card => {
      const clipboardData = new DataTransfer()
      clipboardData.setData('text/plain', 'Private draft')
      card.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true }))
    })
    assert.deepEqual(await saved(), before)
    await reader.setViewportSize({ width: 390, height: 844 })
    const id = await owner.evaluate(async () => {
      const { useDiagram } = await import('/src/state/store.ts')
      const store = useDiagram.getState()
      const id = store.addBlock('service', { x: 20, y: 140 })
      store.updateBlock(id, { name: 'Unpublished queue' })
      return id
    })
    await workspace.locator('option').filter({ hasText: 'Unpublished queue' }).waitFor({ state: 'attached' })
    await workspace.getByRole('combobox', { name: 'Inspect', exact: true }).selectOption(id)
    await workspace.locator('.inspector__body h3').filter({ hasText: 'Unpublished queue' }).waitFor()
    const node = workspace.locator('.react-flow__node[data-id="' + id + '"]')
    await node.waitFor()
    await owner.evaluate(async id => {
      const { useDiagram } = await import('/src/state/store.ts')
      const { model } = useDiagram.getState()
      useDiagram.setState({ model: { ...model, layout: { ...model.layout, [id]: { ...model.layout[id], x: 420 } } } })
    }, id)
    await workspace.locator('.react-flow__node[data-id="' + id + '"][style*="420px"]').waitFor()
    const connections = await workspace.locator('.react-flow__edge').count()
    await owner.evaluate(async id => {
      const { useDiagram } = await import('/src/state/store.ts')
      const store = useDiagram.getState()
      store.updateBlock(id, { name: 'Renamed queue' })
      store.addBlock('service', { x: 700, y: 140 }, id)
    }, id)
    await node.getByText('Renamed queue', { exact: false }).waitFor()
    await workspace.locator('.react-flow__edge').nth(connections).locator('.react-flow__edge-path[d]').waitFor({ state: 'attached' })
    await owner.evaluate(async id => {
      const { useDiagram } = await import('/src/state/store.ts')
      useDiagram.getState().removeElements([id], [])
    }, id)
    await node.waitFor({ state: 'detached' })
    await workspace.locator('.react-flow__edge').nth(connections).waitFor({ state: 'detached' })
    assert.deepEqual(await saved(), before)
    // A large group still crosses the viewport after all its contents move away.
    await owner.evaluate(async () => {
      const { useDiagram } = await import('/src/state/store.ts')
      const store = useDiagram.getState()
      store.group(store.model.nodes.map(node => node.id))
    })
    const group = workspace.locator('.react-flow__node-group').first()
    await group.waitFor()
    assert.deepEqual(await group.evaluate(el => [getComputedStyle(el).paddingLeft, getComputedStyle(el).borderLeftWidth]), ['0px', '0px'])
    await fitted()
    await owner.evaluate(async () => {
      const { useDiagram } = await import('/src/state/store.ts')
      const { model } = useDiagram.getState()
      const layout = { ...model.layout }
      for (const { id, parent } of model.nodes) {
        const box = layout[id]
        layout[id] = parent ? { ...box, x: box.x + 10000 } : { ...box, w: box.w + 10000 }
      }
      useDiagram.setState({ model: { ...model, layout } })
    })
    await reader.waitForFunction(() => document.querySelector('.live-view .react-flow__node-group').offsetWidth > 10000)
    await fitted()
    assert.deepEqual(await saved(), before)
    await button(reader, 'Leave live view').tap()
    await workspace.waitFor({ state: 'hidden' })
    await reader.getByRole('main', { name: 'The drawing' }).waitFor()
    await owner.getByText('0 viewing now', { exact: true }).waitFor()
    assert.deepEqual(await saved(), before)
    const shareName = reader.getByLabel('Show my profile name to everyone in this session')
    await shareName.uncheck()
    await button(reader, 'Join live view').tap()
    await owner.getByText('1 viewing without a name').waitFor()
    await button(reader, 'Leave live view').tap()
    await shareName.waitFor()
    assert.equal(await shareName.isChecked(), false)
    await button(reader, 'Join live view').tap()
    await reader.getByText('1 viewing now', { exact: true }).click()
    await reader.getByText('1 viewing without a name').waitFor()
    await workspace.getByRole('combobox', { name: 'Inspect', exact: true }).waitFor()
    await reader.evaluate(() => window.discussionSmoke.signIn(null))
    await workspace.waitFor({ state: 'hidden' })
    await reader.evaluate(() => window.discussionSmoke.signIn('ben'))
    await button(reader, 'Join live view').tap()
    await workspace.getByRole('combobox').waitFor()
    await service.access('remove-reader')
    await reader.getByText(/Access lost/).waitFor()
    assert.deepEqual(await saved(), before)
    await button(owner, 'End session').press('Enter')
    await owner.getByText('Live session ended.').waitFor()
    await service.access('add-reader')
    await button(owner, 'Dismiss').first().click()
    await button(owner, 'Start live session').press('Enter')
    await button(owner, 'Start sharing live').press('Enter')
    await owner.getByText('Sharing unpublished changes', { exact: false }).waitFor()
    await reader.evaluate(() => window.discussionSmoke.signIn(null))
    await reader.evaluate(() => window.discussionSmoke.signIn('ben'))
    await button(reader, 'Join live view').tap()
    await workspace.getByRole('combobox').waitFor()
    await owner.evaluate(async () => {
      const { useDiagrams } = await import('/src/state/diagrams.ts')
      await useDiagrams.getState().create('Unshared drawing')
    })
    await button(owner, 'End session').waitFor({ state: 'hidden' })
    await owner.waitForFunction(() => !document.querySelector('.live-strip'))
    await reader.getByText('Live session ended.').waitFor()
    assert.deepEqual(await saved(), before)
    assert.equal((await records.get(LINK)).version, 1)
    assert.deepEqual(errors, [])
    process.stdout.write(engine.name() + ' live view passed\n')
  } catch (error) {
    for (const context of browser.contexts()) for (const page of context.pages()) console.error((await page.locator('body').innerText()).slice(-350))
    console.error(errors)
    throw error
  } finally {
    await browser.close()
    await hub?.close()
    await vite.close()
  }
}
for (const engine of [chromium, webkit]) await walk(engine)
