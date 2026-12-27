import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createServer } from 'vite'
import { chromium } from 'playwright'

const vite = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false } })
let browser
try {
  await vite.listen()
  browser = await chromium.launch()
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 850 }, reducedMotion: 'reduce', hasTouch: width < 600 })
    page.setDefaultTimeout(7000)
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    const current = () => page.evaluate(async () => (await import('/src/state/store.ts')).useDiagram.getState().model)
    const button = name => page.getByRole('button', { name, exact: true })
    // Exercise the browser controls without writing the machine's clipboard or granting real tools.
    await page.addInitScript(() => {
      window.testCopies = []
      window.testTools = []
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => window.testCopies.push(text) } })
      Object.defineProperty(document, 'modelContext', { value: {
        registerTool: async (tool, { signal }) => window.testTools.push({ tool, signal }),
      } })
    })
    await page.goto(vite.resolvedUrls.local[0] + '?example=orders')
    await page.locator('.ovpage, .react-flow__node').first().waitFor()
    if (width === 1440) {
      const orders = page.locator('.react-flow__node').filter({ hasText: 'Orders API' }).first()
      await orders.click()
      const gap = await orders.evaluate(el => el.querySelector('.opens-marker').getBoundingClientRect().top -
        el.querySelector('.block__summary').getBoundingClientRect().bottom)
      assert.ok(gap >= 0, 'the diagram marker overlaps the Orders API settings')
      const copy = async (prefix, count) => {
        await button('Copy context for an agent').first().click()
        await page.waitForFunction(n => window.testCopies.length === n, count)
        const text = await page.evaluate(() => window.testCopies.at(-1))
        assert.ok(text.includes(prefix))
        assert.ok(text.includes('do not guess'))
        assert.ok(text.length <= 6000)
      }
      await page.locator('.lens-switch').getByText('About', { exact: true }).click()
      await copy('Block: Orders API', 1)
      await page.locator('#tab-flows').click()
      await copy('Scenario:', 2)
      await page.locator('.lens-switch').getByText('Questions', { exact: true }).click()
      await copy('Question:', 3)
      await button('More').click()
      await page.getByRole('button', { name: /^Allow browser agent review/ }).click()
      assert.equal(await page.evaluate(() => window.testTools.length), 0)
      await button('Allow for this diagram').click()
      await page.waitForFunction(() => window.testTools.length === 2)
      assert.deepEqual(await page.evaluate(() => window.testTools.map(({ tool }) => tool.name)), ['review_open', 'review_preview'])
      await button('Agent can read this · Stop').click()
      assert.equal(await page.evaluate(() => window.testTools.every(({ signal }) => signal.aborted)), true)
    }
    await page.locator('.lens-switch').getByText('Changes', { exact: true }).click()
    await page.locator('.changes-panel').getByText('Proposed change', { exact: false }).first().click()
    const dialog = page.getByRole('dialog', { name: 'Compare designs' })
    const field = dialog.getByRole('textbox', { name: 'Agent handoff' })
    const base = await current()
    const task = model => JSON.stringify({
      baseRevision: 'sha256:' + createHash('sha256').update(JSON.stringify(model, null, 2) + '\n').digest('hex'),
      proposal: { patchVersion: 1, operations: model.nodes.slice(0, 2).map(({ id }, index) => ({
        op: 'update', target: 'block', id, changes: { name: 'Proposal ' + index },
      })) },
    })
    if (width === 1440) {
      const unsafe = JSON.parse(task(base))
      unsafe.proposal.operations = [{ op: 'update', target: 'block', id: base.nodes[0].id, changes: { opens: 'missing' } }]
      await field.fill(JSON.stringify(unsafe))
      await button('Preview proposal').click()
      await dialog.getByText(/Cannot change the diagrams linked/).waitFor()
      await button('Accept').first().click()
      await dialog.getByText(/Cannot change the diagrams linked/).waitFor()
      assert.ok(await button('Apply to local draft (1)').isDisabled())
      assert.deepEqual(await current(), base)
    }
    await field.fill(task(base))
    await button('Preview proposal').click()
    const review = page.getByRole('region', { name: 'Proposed change' })
    await review.getByText(/Settles/).waitFor()
    assert.equal(await review.evaluate(el => el.scrollWidth <= el.clientWidth + 1), true)
    if (width === 390) {
      assert.equal(await button('Accept').count(), 0)
      assert.deepEqual(await current(), base)
    } else {
      await page.evaluate(async () => {
        const { useDiagram } = await import('/src/state/store.ts')
        const state = useDiagram.getState()
        state.updateBlock(state.model.nodes[0].id, { name: 'Concurrent edit' })
      })
      await review.getByText(/base diagram changed/).waitFor()
      await review.getByRole('button', { name: 'Re-check' }).click()
      await dialog.getByText(/Stale base revision/).waitFor()
      const fresh = await current()
      assert.equal(fresh.nodes[0].name, 'Concurrent edit')
      await field.fill(task(fresh))
      await button('Preview proposal').click()
      await review.getByText(/Settles/).waitFor()
      await button('Accept the rest').click()
      await review.getByText(/0 more selected/).waitFor()
      await button('Accept').first().click()
      await button('Reject').last().click()
      await button('Apply to local draft (1)').click()
      await dialog.waitFor({ state: 'detached' })
      const next = await current()
      assert.equal(next.nodes[0].name, 'Proposal 0')
      assert.equal(next.nodes[0].evidence[''].origin, 'generated')
      assert.deepEqual(next.nodes[1], fresh.nodes[1])
      await page.locator('.lens-switch').getByText('Questions', { exact: true }).click()
      await page.getByText('Has a person checked this value?', { exact: false }).first().waitFor()
      await page.keyboard.press('Control+z')
      await page.waitForFunction(async () => (await import('/src/state/store.ts')).useDiagram.getState().model.nodes[0].name === 'Concurrent edit')
    }
    if (width === 1440) {
      await page.waitForFunction(() => localStorage.getItem('sruja')?.includes('Concurrent edit'))
      await page.evaluate(() => {
        const saved = JSON.parse(localStorage.getItem('sruja'))
        const root = saved.diagrams.find(entry => entry.id === saved.open)
        const copy = structuredClone(root)
        copy.id = 'other'
        copy.systemId = 'peer'
        copy.name = 'A colleague’s version'
        copy.model.nodes[0].name = 'Peer rename'
        delete copy.model.nodes[0].evidence
        saved.systems.peer = { ...saved.systems[root.systemId], id: 'peer', name: copy.name, rootDiagramId: copy.id, lastOpenedDiagramId: copy.id }
        saved.diagrams.push(copy)
        localStorage.setItem('sruja', JSON.stringify(saved))
      })
      await page.goto(vite.resolvedUrls.local[0])
      await page.locator('.react-flow__node').first().waitFor()
      await page.locator('.topbar__home').click()
      const search = page.getByRole('searchbox', { name: 'Search diagrams on this device' })
      await search.fill(' COLLEAGUE ')
      assert.equal(await page.locator('.library__diagrams li').count(), 1)
      await search.fill('no-such-diagram')
      await page.getByText('No diagrams found on this device.').waitFor()
      await search.press('Escape')
      assert.equal(await search.inputValue(), '')
      assert.ok(await page.locator('.library__diagrams li').count() > 1)
      await search.press('Escape')
      await page.locator('.library').waitFor({ state: 'detached' })
      await page.locator('.lens-switch').getByText('Changes', { exact: true }).click()
      await page.locator('.changes-panel').getByRole('button', { name: /^Compare designs/ }).click()
      await dialog.getByRole('button', { name: 'A colleague’s version' }).click()
      await review.getByText(/Settles/).waitFor()
      await review.getByRole('button', { name: 'Accept the rest' }).click()
      await review.getByRole('button', { name: 'Accept', exact: true, pressed: true }).click()
      await review.getByText('Selection confirmed.').waitFor()
      await button('Apply to local draft (1)').click()
      await dialog.waitFor({ state: 'detached' })
      const peer = await current()
      assert.equal(peer.nodes[0].name, 'Peer rename')
      await page.locator('.changes-panel').getByRole('button', { name: /^Compare with what is deployed/ }).click()
      await page.locator('#compare-deployed-file').setInputFiles({
        name: 'compose.yml', mimeType: 'text/yaml', buffer: Buffer.from('services:\n  invoicer: {}\n'),
      })
      const added = review.locator('li').filter({ hasText: 'Add invoicer' })
      await added.getByRole('button', { name: 'Accept' }).click()
      await button('Apply to local draft (1)').click()
      await dialog.waitFor({ state: 'detached' })
      const deployed = await current()
      assert.equal(deployed.nodes.length, peer.nodes.length + 1)
      assert.equal(deployed.nodes.at(-1).name, 'invoicer')
      assert.equal(deployed.deployed.scope, 'compose')
      assert.equal(deployed.nodes[0].name, 'Peer rename')
    }
    assert.deepEqual(errors, [])
    console.log(width, 'proposal review, local scope and evidence')
    await page.close()
  }
} finally {
  await browser?.close()
  await vite.close()
}
