// Run with a local Firebase Auth emulator and FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:PORT.
// A separate temporary build, an anonymous emulator user and an in-memory share service.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { join, extname } from 'node:path'
import { tmpdir } from 'node:os'
import { chromium } from 'playwright'
import { build } from 'vite'
import { answer } from '../server/src/service.ts'
import { aFakeDb } from '../server/test/shareDb.ts'

const host = process.env.FIREBASE_AUTH_EMULATOR_HOST
assert.match(host ?? '', /^127\.0\.0\.1:\d+$/)
const emulator = 'http://' + host
const outDir = await mkdtemp(join(tmpdir(), 'sruja-offline-'))
const context = await chromium.launchPersistentContext('', {
  viewport: { width: 390, height: 844 }, hasTouch: true, channel: 'chromium',
})
const secondBrowser = await chromium.launch()
let loseReply = false
let writes = 0
const accepted = []
let online = true
let owner
const service = {
  PLAN_DB: aFakeDb(), clientAddress: () => '192.0.2.1',
  verifyFirebase: async token => {
    const response = await fetch(emulator + '/identitytoolkit.googleapis.com/v1/accounts:lookup?key=demo', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken: token }),
    })
    const uid = (await response.json()).users?.[0]?.localId
    return uid && uid === owner ? { uid, personalGoogle: true, authTime: Date.now() / 1000, signInProvider: 'google.com' } : null
  },
}
const server = createServer(async (req, res) => {
  if (!online) return req.socket.destroy()
  const url = new URL(req.url, origin)
  if (url.pathname.startsWith('/plans')) {
    const chunks = []
    for await (const part of req) chunks.push(part)
    const response = await answer(new Request(url, {
      method: req.method, headers: req.headers, body: chunks.length ? Buffer.concat(chunks) : undefined,
    }), service)
    const body = await response.text()
    if (response.ok && req.method === 'PUT') {
      const change = JSON.parse(Buffer.concat(chunks).toString())
      accepted.push({ previous: change.version, ...JSON.parse(body), bundle: JSON.parse(change.text) })
      writes++
      if (loseReply) {
        loseReply = false
        res.writeHead(503)
        res.end('{}')
        return
      }
    }
    res.writeHead(response.status, { 'Content-Type': 'application/json' })
    res.end(body)
    return
  }
  if (url.pathname === '/seed') {
    res.writeHead(200, { 'Content-Type': 'text/html' })
    res.end('<script type="module" src="/seed.js"></script>')
    return
  }
  const path = url.pathname === '/' ? '/index.html' : url.pathname
  const data = await readFile(join(outDir, path)).catch(() => null)
  const type = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml' }[extname(path)]
  res.writeHead(data ? 200 : 404, { 'Content-Type': type || 'application/octet-stream' })
  res.end(data)
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const origin = 'http://127.0.0.1:' + server.address().port
service.ALLOWED_ORIGINS = origin
const config = { apiKey: 'demo', projectId: 'demo-sruja-offline', authDomain: 'demo.invalid' }
Object.assign(process.env, {
  VITE_FIREBASE_API_KEY: config.apiKey, VITE_FIREBASE_PROJECT_ID: config.projectId,
  VITE_FIREBASE_AUTH_DOMAIN: config.authDomain, VITE_SHARE_SERVICE: origin,
})
try {
  await build({ build: { outDir }, logLevel: 'error' })
  const seed = `
    import { initializeApp } from 'firebase/app'
    import { getAuth, signInAnonymously, connectAuthEmulator } from 'firebase/auth'
    const auth = getAuth(initializeApp(${JSON.stringify(config)}))
    connectAuthEmulator(auth, '${emulator}')
    window.login = signInAnonymously(auth).then(result => result.user.uid)
  `
  await build({ configFile: false, publicDir: false, logLevel: 'error', plugins: [{
    name: 'seed', resolveId(id) { if (id === 'seed') return 'seed' }, load(id) { if (id === 'seed') return seed },
  }], build: { outDir, emptyOutDir: false, rolldownOptions: { input: 'seed', output: { entryFileNames: 'seed.js' } } } })
  context.setDefaultTimeout(15000)
  const authRoute = async route => {
    const url = new URL(route.request().url())
    if (!online || !['identitytoolkit.googleapis.com', 'securetoken.googleapis.com'].includes(url.hostname)) return route.abort()
    const response = await route.fetch({ url: emulator + '/' + url.host + url.pathname + url.search })
    await route.fulfill({ response, headers: { ...response.headers(), 'access-control-allow-origin': '*' } })
  }
  await context.route(/^https:/, authRoute)
  const page = await context.newPage()
  page.on('pageerror', e => console.error(e.message))
  await page.goto(origin + '/seed')
  owner = await page.evaluate(() => window.login)
  assert.ok(owner)
  // Copy only the emulator sign-in, before opening the editor or creating any plans.
  const device = await secondBrowser.newContext({ storageState: await context.storageState({ indexedDB: true }) })
  await device.route(/^https:/, authRoute)
  device.setDefaultTimeout(15000)
  await page.goto(origin + '/?example=sruja&review=1')
  await page.waitForFunction(() => JSON.parse(localStorage.sruja || '{}').diagrams?.length === 4)
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.sruja)
    const root = s.diagrams.find(d => d.id === s.open)
    const model = structuredClone(root.model)
    model.nodes.push({ id: 'q1', name: 'Delivery queue', type: 'queue', props: {} })
    model.layout.q1 = { x: 0, y: 750, w: 200, h: 64 }
    const name = 'Delivery proposal'
    s.systems.future = { ...s.systems[root.systemId], id: 'future', name, rootDiagramId: 'future', lastOpenedDiagramId: 'future' }
    s.diagrams.push({ ...root, id: 'future', name, model, systemId: 'future', parent: null })
    localStorage.sruja = JSON.stringify(s)
  })
  const compare = async p => {
    await p.goto(origin)
    await p.getByRole('button', { name: 'Changes', exact: true }).first().click()
    await p.getByRole('button', { name: /^Current vs target/ }).first().click()
    return p.getByRole('dialog', { name: 'Compare designs' })
  }
  const d = await compare(page)
  const button = (dialog, name) => dialog.getByRole('button', { name, exact: true }).click()
  await d.getByLabel('Target diagram', { exact: true }).selectOption('future')
  await d.getByLabel('Show implementation status').check()
  await d.locator('[name=change-status]').first().selectOption('Planned')
  await button(d, 'Save plan')
  await d.getByText('Sync across devices').click()
  await button(d, 'Create account plan')
  await d.getByText('Offline access', { exact: true }).click()
  await button(d, 'Make available offline')
  await d.getByText('Available offline', { exact: true }).waitFor()
  console.log('Saved account plan and installed shell')
  await page.close()
  online = false
  await context.setOffline(true)
  const phone = await context.newPage()
  const view = await compare(phone)
  await view.locator('.account-plan').first().tap()
  await view.getByText(/Offline copy ·/).waitFor()
  await view.getByText('View diagrams').tap()
  const artwork = view.locator('.plan-artwork img')
  await artwork.evaluate(img => img.decode())
  await button(view, 'Target')
  await artwork.evaluate(img => img.decode())
  assert.match(await artwork.getAttribute('alt'), /Delivery proposal/)
  await button(view, 'Zoom in')
  await button(view, 'Zoom out')
  assert.ok(await view.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
  if (process.env.PLAN_SHOTS) await phone.screenshot({ path: process.env.PLAN_SHOTS + '/account-offline-390.png' })
  await view.getByText('View diagrams').tap()
  const status = view.locator('[name=change-status]').first()
  assert.equal(await status.inputValue(), 'Planned')
  await status.selectOption('Built')
  await view.getByText(/Saved on this device/).waitFor()
  assert.equal(writes, 1)
  console.log('Fresh offline navigation, both drawings and progress passed')
  await phone.waitForFunction(async () => (await (await navigator.serviceWorker.ready).sync.getTags()).includes('sruja-progress'))
  await phone.close()
  online = true
  await context.setOffline(false)
  const observer = await context.newPage()
  const cdp = await context.newCDPSession(observer)
  const registration = new Promise(resolve => cdp.on('ServiceWorker.workerRegistrationUpdated', event => {
    for (const reg of event.registrations) if (reg.scopeURL === origin + '/') resolve(reg.registrationId)
  }))
  await cdp.send('ServiceWorker.enable')
  const registrationId = await Promise.race([registration, new Promise((_, reject) =>
    setTimeout(() => reject(new Error('No offline worker registration')), 10000).unref())])
  // Prefer a real browser wakeup. Drive the registered handler if Chromium defers scheduling.
  for (let i = 0; i < 50 && writes === 1; i++) await new Promise(resolve => setTimeout(resolve, 100))
  console.log(writes === 1 ? 'Dispatching registered event via CDP' : 'Chromium scheduled the registered event')
  if (writes === 1) await cdp.send('ServiceWorker.dispatchSyncEvent', { origin, registrationId, tag: 'sruja-progress', lastChance: false })
  for (let i = 0; i < 100 && writes === 1; i++) await new Promise(resolve => setTimeout(resolve, 100))
  assert.equal(writes, 2)
  console.log('Background update with editor closed passed')
  await observer.setViewportSize({ width: 1366, height: 900 })
  await context.setOffline(true)
  online = false
  const back = await compare(observer)
  await observer.locator('.topbar__logo').first().evaluate(img => img.decode())
  await back.locator('.account-plan').first().click()
  await back.getByText('Plan history (2)').waitFor()
  assert.equal(await back.locator('[name=change-status]').first().inputValue(), 'Built')
  await back.getByText('View diagrams').click()
  await back.locator('.plan-artwork img').evaluate(img => img.decode())
  assert.ok(await back.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
  if (process.env.PLAN_SHOTS) await observer.screenshot({ path: process.env.PLAN_SHOTS + '/account-offline-desktop.png' })
  await button(back, 'Target')
  const canvas = observer.getByRole('dialog', { name: 'Edit account diagram' })
  const shot = async label => {
    if (process.env.PLAN_SHOTS) await observer.screenshot({ path: process.env.PLAN_SHOTS + '/canvas-' + label + '.png' })
  }
  observer.on('pageerror', error => console.error(error.message))
  const library = () => observer.evaluate(() => JSON.parse(localStorage.sruja).diagrams.map(row => row.model))
  const beforeCanvas = await library()
  await button(back, 'Open canvas')
  await canvas.locator('.react-flow__node').first().waitFor()
  await button(canvas, 'Fit all')
  await shot('initial')
  await canvas.evaluate(el => {
    const dataTransfer = new DataTransfer()
    dataTransfer.items.add(new File([JSON.stringify(JSON.parse(localStorage.sruja).diagrams[0].model)], 'example.json', { type: 'application/json' }))
    el.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }))
  })
  await canvas.locator('select[name=canvas-selection]').selectOption({ index: 1 })
  await canvas.getByText('Position and size').click()
  const x = canvas.locator('[name=canvas-x]')
  await x.fill('123')
  // Escape flushes the active number field, even before the debounce has run.
  await x.press('Escape')
  await canvas.waitFor({ state: 'hidden' })
  await back.getByText(/Diagram edits saved on this device/).waitFor()
  await button(back, 'Open canvas')
  await canvas.locator('select[name=canvas-selection]').selectOption({ index: 1 })
  await canvas.getByText('Position and size').click()
  assert.equal(await x.inputValue(), '123')
  await button(canvas, 'Close canvas')
  assert.deepEqual(await library(), beforeCanvas)
  await button(back, 'Open canvas')
  await canvas.locator('.react-flow__node').first().waitFor()
  await button(canvas, 'Add block')
  await canvas.getByLabel('Block name', { exact: true }).fill('Offline delivery worker')
  const item = canvas.locator('.react-flow__node.selected').first()
  await item.waitFor()
  await shot('desktop')
  assert.equal(await canvas.getByLabel('Block name', { exact: true }).inputValue(), 'Offline delivery worker')
  const drag = async (element, x, y) => {
    const box = await element.boundingBox()
    const start = [box.x + box.width / 2, box.y + box.height / 2]
    await observer.mouse.move(...start)
    await observer.mouse.down()
    await observer.mouse.move(start[0] + x, start[1] + y, { steps: 10 })
    await observer.mouse.up()
    await observer.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  }
  const firstBox = await item.boundingBox()
  await drag(item, 100, 65)
  const moved = await item.boundingBox()
  assert.ok(moved.x > firstBox.x + 70, JSON.stringify([firstBox, moved]))
  await canvas.getByRole('button', { name: 'Undo', exact: true }).focus()
  await observer.keyboard.press('Control+z')
  assert.ok(Math.abs((await item.boundingBox()).x - firstBox.x) < 2)
  await button(canvas, 'Redo')
  assert.ok(Math.abs((await item.boundingBox()).x - moved.x) < 2)
  await drag(item.locator('.react-flow__resize-control.handle'), 70, 40)
  assert.ok((await item.boundingBox()).width > moved.width + 30)
  await canvas.locator('select[name=canvas-connect]').selectOption('q1')
  await button(canvas, 'Connect')
  await canvas.getByLabel('Connection label', { exact: true }).fill('Offline dispatch')
  await button(canvas, 'Delete selection')
  await button(canvas, 'Undo')
  const savedHere = canvas.locator('footer').filter({ hasText: /Saved on this device/ })
  const synced = canvas.locator('footer').filter({ hasText: /Synced/ })
  await savedHere.waitFor()
  assert.deepEqual(await library(), beforeCanvas)
  console.log('Account canvas Escape, movement, undo/redo, resize, connection and Library isolation passed')
  // Reload the live editor directly. No close button or manual save can flush the queue.
  const offlineWrites = writes
  assert.equal(offlineWrites, 2)
  await observer.setViewportSize({ width: 390, height: 844 })
  const restored = await compare(observer)
  await restored.locator('.account-plan').first().click()
  await restored.getByText('Offline delivery worker', { exact: true }).first().waitFor()
  await restored.getByText('View diagrams').click()
  await button(restored, 'Target')
  await button(restored, 'Open canvas')
  await canvas.locator('.react-flow__node').first().waitFor()
  await observer.setViewportSize({ width: 844, height: 390 })
  await button(canvas, 'Fit all')
  await shot('landscape')
  assert.ok(await canvas.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
  await observer.setViewportSize({ width: 390, height: 844 })
  await button(canvas, 'Auto layout')
  await canvas.getByRole('button', { name: 'Undo', exact: true, disabled: false }).waitFor()
  await button(canvas, 'Undo')
  await canvas.locator('select[name=canvas-selection]').selectOption({ index: 1 })
  const notes = canvas.getByRole('textbox', { name: 'Block notes' })
  await notes.fill('Edited from the phone')
  await savedHere.waitFor()
  assert.equal(writes, offlineWrites)
  await shot('phone')
  assert.ok(await canvas.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
  online = true
  await context.setOffline(false)
  // Verify the service's actual payload and acknowledgement while the canvas is still open.
  const waitForNote = async expected => {
    for (let i = 0; i < 150 && accepted.at(-1).bundle.target.model.nodes[0].notes !== expected; i++) {
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    assert.equal(accepted.at(-1).bundle.target.model.nodes[0].notes, expected)
    await synced.waitFor()
    assert.equal(await notes.inputValue(), expected)
  }
  await waitForNote('Edited from the phone')
  const reconnected = accepted.at(-1)
  await notes.fill('Draft while online')
  await notes.fill('Latest phone revision')
  await waitForNote('Latest phone revision')
  assert.notEqual(accepted.at(-1).version, reconnected.version)
  assert.ok(accepted.at(-1).bundle.history.some(row => row.id === reconnected.bundle.history[0].id))
  assert.deepEqual(await library(), beforeCanvas)
  console.log('Open canvas autosaved offline, synced on reconnect and sent a later online revision')
  const other = await device.newPage()
  const remote = await compare(other)
  await button(remote, 'Open account plans')
  await remote.locator('.account-plan').first().click()
  await remote.getByText('Offline delivery worker', { exact: true }).first().waitFor()
  await remote.getByText('View diagrams').click()
  await button(remote, 'Target')
  await button(remote, 'Open canvas')
  const peer = other.getByRole('dialog', { name: 'Edit account diagram' })
  await peer.locator('.react-flow__node').first().waitFor()
  const edgeId = await peer.locator('select[name=canvas-selection] optgroup[label=Connections] option').last().getAttribute('value')
  await peer.locator('select[name=canvas-selection]').selectOption(edgeId)
  assert.equal(await peer.getByLabel('Connection label', { exact: true }).inputValue(), 'Offline dispatch')
  await peer.locator('select[name=canvas-selection]').selectOption({ index: 1 })
  assert.equal(await peer.getByRole('textbox', { name: 'Block notes' }).inputValue(), 'Latest phone revision')
  // Commit a write but return a gateway error. The peer must see that revision
  // without reopening, and can then build on it before the first device retries.
  await button(peer, 'Fit all')
  loseReply = true
  const lost = observer.waitForResponse(reply => reply.status() === 503 && reply.request().method() === 'PUT')
  await notes.fill('Committed without reply')
  await button(canvas, 'Fit all')
  await lost
  await context.setOffline(true)
  await savedHere.waitFor()
  await other.evaluate(() => window.dispatchEvent(new Event('focus')))
  await peer.getByText('Committed without reply', { exact: true }).first().waitFor()
  await peer.locator('select[name=canvas-selection]').selectOption({ index: 1 })
  const peerNotes = peer.getByRole('textbox', { name: 'Block notes' })
  assert.equal(await peerNotes.inputValue(), 'Committed without reply')
  const peerSent = other.waitForResponse(reply => reply.request().method() === 'PUT' && reply.ok())
  await peerNotes.fill('Newer peer revision')
  await peerSent
  await peer.locator('footer').filter({ hasText: /Synced/ }).waitFor()
  await context.setOffline(false)
  await synced.waitFor()
  await canvas.getByText('Newer peer revision', { exact: true }).first().waitFor()
  await canvas.locator('select[name=canvas-selection]').selectOption({ index: 1 })
  assert.equal(await notes.inputValue(), 'Newer peer revision')
  console.log('Open receiving canvas adopted peer revisions after a lost acknowledgement')
  await button(peer, 'Done')
  await button(remote, 'Edit diagram')
  console.log('Offline revision survived reload and the latest revision reached an independent browser')
  await context.setOffline(true)
  const beforeConflict = writes
  await canvas.getByLabel('Block name', { exact: true }).fill('Local competing edit')
  await observer.keyboard.press('Control+s')
  await canvas.waitFor({ state: 'hidden' })
  await restored.getByText(/Diagram edits saved on this device/).waitFor()
  await remote.getByLabel('Block name', { exact: true }).fill('Remote competing edit')
  const sent = other.waitForResponse(reply => reply.request().method() === 'PUT' && reply.ok())
  await button(remote, 'Save diagram')
  await sent
  await remote.getByText(/Diagram edits saved on this device/).waitFor({ state: 'hidden' })
  assert.equal(writes, beforeConflict + 1)
  const beforeBackground = writes
  await context.setOffline(false)
  await restored.getByText(/Another device changed the diagrams/).waitFor()
  await restored.getByText('Local competing edit', { exact: true }).first().waitFor()
  observer.once('dialog', dialog => dialog.accept())
  await button(restored, 'Discard diagram edits')
  await restored.getByText('Remote competing edit', { exact: true }).first().waitFor()
  assert.equal(writes, beforeBackground)
  console.log('Competing device edits stayed separate until explicit discard')
  await context.setOffline(true)
  await button(restored, 'Current')
  await button(restored, 'Edit diagram')
  await button(restored, 'Add block')
  await restored.getByLabel('Block name', { exact: true }).fill('Background edit')
  await button(restored, 'Save diagram')
  await restored.getByText(/Diagram edits saved on this device/).waitFor()
  await observer.waitForFunction(async () => (await (await navigator.serviceWorker.ready).sync.getTags()).includes('sruja-progress'))
  const blank = await context.newPage()
  const worker = await context.newCDPSession(blank)
  await worker.send('ServiceWorker.enable')
  await observer.close()
  await context.setOffline(false)
  for (let i = 0; i < 50 && writes === beforeBackground; i++) await new Promise(resolve => setTimeout(resolve, 100))
  console.log(writes === beforeBackground ? 'Dispatching diagram event via CDP' : 'Chromium scheduled the diagram event')
  if (writes === beforeBackground) await worker.send('ServiceWorker.dispatchSyncEvent', { origin, registrationId, tag: 'sruja-progress', lastChance: false })
  for (let i = 0; i < 80 && writes === beforeBackground; i++) await new Promise(resolve => setTimeout(resolve, 100))
  console.log('Writes after reconnect', writes)
  assert.equal(writes, beforeBackground + 1)
  await other.bringToFront()
  await remote.getByText('Plan history (' + accepted.at(-1).bundle.history.length + ')').waitFor({ timeout: 30000 })
  await remote.getByText('Background edit', { exact: true }).first().waitFor()
  await button(remote, 'Current')
  await button(remote, 'Edit diagram')
  assert.match(await remote.locator('select[name=plan-block]').textContent(), /Background edit/)
  await button(remote, 'Cancel editing')
  assert.equal(writes, beforeBackground + 1)
  console.log('Closed editor synced a diagram and open peer refreshed')

  // The closed editor has the last background save cached. Recover the preceding
  // drawing pair on the other device without disturbing that offline copy.
  await context.setOffline(true)
  const beforeRestore = accepted.at(-1)
  const source = accepted.at(-2).bundle
  const original = beforeRestore.bundle
  assert.equal(original.version, 2)
  assert.notDeepEqual(source.current, original.current)
  assert.deepEqual(source.target, original.target)
  assert.equal(original.revisions[0].id, source.history[0].id)
  const preview = remote.locator('[aria-label="Revision preview"]')
  const comparison = preview.locator('[aria-label="Revision comparison"]')
  const comparisonImages = comparison.locator('.plan-artwork img')
  const backgroundChange = comparison.getByRole('button', { name: /Background edit/ })
  const readComparison = async () => {
    await comparisonImages.nth(1).waitFor()
    assert.equal(await comparisonImages.count(), 2)
    await comparisonImages.evaluateAll(images => Promise.all(images.map(img => img.decode())))
    assert.ok(await preview.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
    assert.ok(await comparison.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
    return comparison.innerText()
  }
  const previewLatest = async length => {
    const summary = remote.getByText('Plan history (' + length + ')', { exact: true })
    await summary.waitFor()
    if (!await summary.evaluate(el => el.closest('details').open)) await summary.click()
    await remote.getByRole('button', { name: 'Preview revision', exact: true }).first().click()
    await preview.waitFor()
  }
  await other.setViewportSize({ width: 390, height: 844 })
  await previewLatest(original.history.length)
  for (const side of ['Current', 'Target']) {
    await button(preview, side)
    const summary = await readComparison()
    if (side === 'Current') {
      // Restoring the previous pair removes the block from the open drawing.
      assert.match(summary, /\b1\s+removed\b/i)
      assert.match(decodeURIComponent(await comparisonImages.first().getAttribute('src')), /#be123c/i)
      if (process.env.PLAN_SHOTS) await other.screenshot({ path: process.env.PLAN_SHOTS + '/revision-comparison-phone.png' })
      await backgroundChange.click()
      assert.equal(await backgroundChange.getAttribute('aria-pressed'), 'true')
      await readComparison()
    } else {
      assert.match(summary, /No drawing changes/i)
      assert.equal(await backgroundChange.count(), 0)
    }
    const download = other.waitForEvent('download')
    await button(preview, 'Download diagram')
    const file = await download
    assert.deepEqual(JSON.parse(await readFile(await file.path(), 'utf8')), source[side.toLowerCase()].model)
    await file.delete()
  }
  assert.ok(await preview.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
  if (process.env.PLAN_SHOTS) await other.screenshot({ path: process.env.PLAN_SHOTS + '/revision-preview-phone.png' })
  await button(preview, 'Cancel preview')
  await preview.waitFor({ state: 'hidden' })
  assert.equal(writes, beforeBackground + 1)

  await other.setViewportSize({ width: 1366, height: 900 })
  await previewLatest(original.history.length)
  assert.match(await readComparison(), /\b1\s+removed\b/i)
  if (process.env.PLAN_SHOTS) await other.screenshot({ path: process.env.PLAN_SHOTS + '/revision-comparison-desktop.png' })
  await button(preview, 'Zoom in')
  await readComparison()
  const panes = comparison.locator('.plan-artwork')
  await panes.first().evaluate(el => { el.scrollLeft = 80 })
  await other.waitForFunction(() => document.querySelectorAll('[aria-label="Revision comparison"] .plan-artwork')[1]?.scrollLeft === 80)
  await button(preview, 'Zoom out')
  await button(preview, 'Restore as new revision')
  assert.equal(writes, beforeBackground + 1)
  const confirmed = other.waitForResponse(reply => reply.request().method() === 'PUT' && reply.ok())
  if (process.env.PLAN_SHOTS) await other.screenshot({ path: process.env.PLAN_SHOTS + '/revision-confirm-desktop.png' })
  await button(preview, 'Confirm restore')
  await confirmed
  await remote.getByText(/Restored to your account as a new revision/).waitFor()
  assert.equal(writes, beforeBackground + 2)
  const recovery = accepted.at(-1)
  assert.equal(recovery.previous, beforeRestore.version)
  assert.deepEqual(recovery.bundle.current, source.current)
  assert.deepEqual(recovery.bundle.target, source.target)
  const [newHead, ...retained] = recovery.bundle.history
  assert.deepEqual(retained, original.history)
  assert.ok(!retained.some(row => row.id === newHead.id))
  assert.ok(newHead.items.length > 0 && newHead.items.every(item => item.status === ''))
  const undoRestore = recovery.bundle.revisions[0]
  assert.equal(undoRestore.id, original.history[0].id)
  assert.deepEqual(undoRestore.current, original.current)
  assert.deepEqual(undoRestore.target, original.target)
  await previewLatest(recovery.bundle.history.length)
  // The direction reverses when previewing the displaced version.
  assert.match(await readComparison(), /\b1\s+added\b/i)
  await backgroundChange.waitFor()
  await button(preview, 'Cancel preview')
  assert.equal(writes, beforeBackground + 2)
  console.log('Read-only downloads, cancellation, conditional restore and recovery of the replaced revision passed')

  // Make a separate edit on Current, then recover only the missing block.
  await button(remote, 'Edit diagram')
  await remote.getByLabel('Block name', { exact: true }).fill('Keep this newer name')
  const renamed = other.waitForResponse(reply => reply.request().method() === 'PUT' && reply.ok())
  await button(remote, 'Save diagram')
  await renamed
  await remote.getByText(/Diagram edits saved on this device/).waitFor({ state: 'hidden' })
  const newer = accepted.at(-1)
  await remote.getByText('Plan history (' + newer.bundle.history.length + ')').click()
  await remote.getByRole('button', { name: 'Preview revision', exact: true }).nth(1).click()
  await backgroundChange.click()
  await button(preview, 'Review selection')
  assert.doesNotMatch(await readComparison(), /1 changed/)
  await button(preview, 'Back to changes')
  assert.equal(writes, beforeBackground + 3)
  assert.equal(await backgroundChange.getAttribute('aria-pressed'), 'true')
  await button(preview, 'Review selection')
  if (process.env.PLAN_SHOTS) await other.screenshot({ path: process.env.PLAN_SHOTS + '/selected-restore-desktop.png' })
  const applied = other.waitForResponse(reply => reply.request().method() === 'PUT' && reply.ok())
  await button(preview, 'Confirm restore')
  await applied
  await remote.getByText(/Restored to your account as a new revision/).waitFor()
  const selected = accepted.at(-1).bundle
  assert.deepEqual(selected.target, newer.bundle.target)
  assert.deepEqual(selected.current.model.nodes.slice(0, -1), newer.bundle.current.model.nodes)
  assert.equal(selected.current.model.nodes.at(-1).name, 'Background edit')
  assert.equal(selected.current.model.nodes[0].name, 'Keep this newer name')
  assert.deepEqual(selected.revisions[0].current, newer.bundle.current)
  assert.deepEqual(selected.history.slice(1), newer.bundle.history)
  assert.ok(selected.history[0].items.every(item => !item.status))
  console.log('Selective restore kept a newer edit and the other drawing')
  // Restore a single connection setting, leaving a newer label and Current intact.
  await button(remote, 'Target')
  await button(remote, 'Open canvas')
  await peer.locator('select[name=canvas-selection]').selectOption(edgeId)
  await peer.getByLabel('Connection label', { exact: true }).fill('Leave this label')
  await peer.getByText('Settings', { exact: true }).click()
  const editSetting = other.waitForResponse(reply => reply.request().method() === 'PUT' && reply.ok())
  await peer.locator('select:has(option[value=grpc])').selectOption('grpc')
  await button(peer, 'Done')
  await editSetting
  await remote.getByText(/Diagram edits saved on this device/).waitFor({ state: 'hidden' })
  const editedPair = accepted.at(-1).bundle
  await previewLatest(editedPair.history.length)
  await comparison.getByRole('button', { name: /connection changed/i }).first().click()
  await comparison.locator('select[name=restore-scope]').selectOption({ label: 'Only protocol' })
  await button(preview, 'Review selection')
  await preview.getByText(/Restore protocol for/).waitFor()
  const appliedSetting = other.waitForResponse(reply => reply.request().method() === 'PUT' && reply.ok())
  await button(preview, 'Confirm restore')
  await appliedSetting
  const settingResult = accepted.at(-1).bundle
  assert.deepEqual(settingResult.current, selected.current)
  assert.deepEqual(settingResult.target.model.edges.at(-1), { ...selected.target.model.edges.at(-1), label: 'Leave this label' })
  assert.equal(writes, beforeBackground + 6)
  console.log('Selective connection setting restore preserved the newer label')
  // Stage a connected pair plus an unrelated rename in one account revision.
  // Working offline here avoids a timing dependency on the autosave interval.
  const beforeBatch = writes
  await button(remote, 'Open canvas')
  const canvasChoice = peer.locator('select[name=canvas-selection]')
  await canvasChoice.selectOption({ index: 1 })
  await device.setOffline(true)
  const blockName = peer.getByLabel('Block name', { exact: true })
  await blockName.fill('Keep this target name')
  await button(peer, 'Add block')
  await blockName.fill('Batch receiver')
  const receiverId = await canvasChoice.inputValue()
  await button(peer, 'Add block')
  await blockName.fill('Batch sender')
  const senderId = await canvasChoice.inputValue()
  await peer.locator('select[name=canvas-connect]').selectOption(receiverId)
  await button(peer, 'Connect')
  await peer.getByLabel('Connection label', { exact: true }).fill('Batch dispatch')
  await button(peer, 'Done')
  const queued = remote.getByText(/Diagram edits saved on this device/)
  await queued.waitFor()
  assert.equal(writes, beforeBatch)
  const nextPut = () => other.waitForResponse(reply => reply.request().method() === 'PUT' && reply.ok())
  const staged = nextPut()
  await device.setOffline(false)
  await staged
  await queued.waitFor({ state: 'hidden' })
  const batch = accepted.at(-1).bundle
  assert.equal(writes, beforeBatch + 1)
  assert.equal(batch.history.length, settingResult.history.length + 1)
  assert.equal(batch.target.model.edges.at(-1).label, 'Batch dispatch')

  await previewLatest(batch.history.length)
  const receiver = comparison.getByRole('button', { name: /Batch receiver.*block removed/i })
  const sender = comparison.getByRole('button', { name: /Batch sender.*block removed/i })
  await receiver.click()
  await button(preview, 'Clear selection')
  assert.equal(await receiver.getAttribute('aria-pressed'), 'false')
  await receiver.click()
  await sender.click()
  await button(preview, 'Current')
  await button(preview, 'Target')
  const required = preview.locator('[aria-label="Required changes"]')
  for (const size of ['desktop', 'phone']) {
    assert.equal(await receiver.getAttribute('aria-pressed'), 'true')
    assert.equal(await sender.getAttribute('aria-pressed'), 'true')
    await button(preview, 'Review selection')
    assert.match(await required.innerText(), /Batch dispatch|Batch sender.*Batch receiver/i)
    assert.ok(await preview.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
    assert.equal(writes, beforeBatch + 1)
    if (process.env.PLAN_SHOTS) {
      await required.scrollIntoViewIfNeeded()
      await other.screenshot({ path: process.env.PLAN_SHOTS + '/batch-restore-' + size + '.png' })
    }
    if (size === 'desktop') {
      await button(preview, 'Back to changes')
      await other.setViewportSize({ width: 390, height: 844 })
    }
  }
  const confirmBatch = async (previous, count) => {
    const sent = nextPut()
    await button(preview, 'Confirm restore')
    await sent
    await remote.getByText(/Restored to your account as a new revision/).waitFor()
    const result = accepted.at(-1).bundle
    assert.equal(writes, count)
    assert.deepEqual(result.history.slice(1), previous.history)
    assert.ok(result.history[0].items.every(item => !item.status))
    assert.equal(result.revisions[0].id, previous.history[0].id)
    assert.deepEqual(result.revisions[0].target, previous.target)
    assert.deepEqual(result.current, previous.current)
    return result
  }
  const removedPair = await confirmBatch(batch, beforeBatch + 2)
  const kept = removedPair.target.model
  assert.equal(kept.nodes[0].name, 'Keep this target name')
  assert.deepEqual(kept.nodes, batch.target.model.nodes.filter(node => ![receiverId, senderId].includes(node.id)))
  assert.deepEqual(kept.edges, settingResult.target.model.edges)
  assert.deepEqual(kept.layout, settingResult.target.model.layout)

  // In the opposite direction, selecting the connection requires both missing endpoints.
  await previewLatest(removedPair.history.length)
  await comparison.getByRole('button', { name: /Batch dispatch.*connection added/i }).click()
  await button(preview, 'Review selection')
  assert.match(await required.innerText(), /Batch receiver/)
  assert.match(await required.innerText(), /Batch sender/)
  const recoveredPair = await confirmBatch(removedPair, beforeBatch + 3)
  const byId = model => Object.fromEntries(model.nodes.map(node => [node.id, node]))
  assert.deepEqual(byId(recoveredPair.target.model), byId(batch.target.model))
  assert.deepEqual(recoveredPair.target.model.edges, batch.target.model.edges)
  assert.deepEqual(recoveredPair.target.model.layout, batch.target.model.layout)
  console.log('Multi-select removed connected blocks and restored both endpoints in one revision per confirmation')

  const latest = await compare(blank)
  await latest.locator('.account-plan').first().click()
  await latest.getByText('Plan history (' + original.history.length + ')').waitFor()
  await latest.getByText('View diagrams').click()
  await button(latest, 'Edit diagram')
  assert.match(await latest.locator('select[name=plan-block]').textContent(), /Background edit/)
  await button(latest, 'Cancel editing')
  await latest.getByText('Plan history (' + original.history.length + ')').click()
  // The second older pair predates both the Current addition and the Target rename.
  await latest.getByRole('button', { name: 'Preview revision', exact: true }).nth(1).click()
  const offlinePreview = latest.locator('[aria-label="Revision preview"]')
  const offlineComparison = offlinePreview.locator('[aria-label="Revision comparison"]')
  await offlineComparison.getByRole('button', { name: /Background edit/ }).waitFor()
  assert.match(await offlineComparison.innerText(), /\b1\s+removed\b/i)
  await offlineComparison.getByRole('button', { name: /Background edit/ }).click()
  await button(offlinePreview, 'Target')
  await offlineComparison.getByRole('button', { name: /block changed/i }).first().click()
  await button(offlinePreview, 'Review selection')
  const summary = await offlinePreview.locator('[aria-label="Your selection"]').innerText()
  assert.match(summary, /on Current/)
  assert.match(summary, /on Target/)
  if (process.env.PLAN_SHOTS) await blank.screenshot({ path: process.env.PLAN_SHOTS + '/selected-restore-phone.png' })
  await button(offlinePreview, 'Confirm restore')
  await latest.getByText(/Restored on this device/).waitFor()
  await latest.getByText('Plan history (' + (original.history.length + 1) + ')').waitFor()
  console.log('Offline batch across Current and Target created one pending revision')
  await latest.getByText(/Diagram edits saved on this device/).waitFor()
  assert.equal(writes, beforeBatch + 3)
  blank.once('dialog', dialog => dialog.accept())
  await button(latest, 'Discard diagram edits')
  await latest.getByText(/Diagram edits saved on this device/).waitFor({ state: 'hidden' })
  await latest.getByText('Available offline', { exact: true }).click()
  await button(latest, 'Remove offline copy')
  await latest.getByText(/Removed this offline copy/).waitFor()
  // A later autosave always targets the previously acknowledged account version.
  for (const [index, record] of accepted.entries()) {
    assert.equal(record.id, accepted[0].id)
    assert.equal(record.previous, accepted[index - 1]?.version ?? null)
  }
  console.log('Conditional writes, offline refresh and removal passed')
} finally {
  await secondBrowser.close()
  await context.close()
  server.close()
  await rm(outDir, { recursive: true, force: true })
}
