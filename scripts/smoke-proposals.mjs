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
      window.testCopyRefused = false
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => {
        if (window.testCopyRefused) throw new Error('The browser would not allow the copy.')
        window.testCopies.push(text)
      } } })
      // The selection fallback copyText tries when the Clipboard API refuses, refused with it.
      const realExecCommand = document.execCommand.bind(document)
      Object.defineProperty(document, 'execCommand', { value: (command, ...rest) =>
        window.testCopyRefused ? false : realExecCommand(command, ...rest) })
      Object.defineProperty(document, 'modelContext', { value: {
        registerTool: async (tool, { signal }) => window.testTools.push({ tool, signal }),
      } })
    })
    await page.goto(vite.resolvedUrls.local[0] + '?example=orders')
    // Phones open the system overview. Select the connection on the diagram,
    // where the navigation bar offers Changes for the current selection.
    if (width === 390) await button('Back to the diagram').click()
    await page.locator('.react-flow__node').first().waitFor()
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
      await page.locator('.lens-switch').getByRole('button', { name: 'Questions', exact: true }).click()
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
    // The connection the scoped request is about, with private values planted around it on the
    // desktop pass: a note with a credential, a label with an internal URL, a secret property.
    const checkout = await current()
    const notif = checkout.nodes.find(n => n.name === 'Notification service')
    const email = checkout.nodes.find(n => n.name === 'Email provider')
    const charge = checkout.edges.find(e => e.from === notif.id && e.to === email.id)
    assert.ok(charge, 'the example holds the Notification service → Email provider connection')
    if (width === 1440) {
      await page.evaluate(async ({ email, charge }) => {
        const { useDiagram } = await import('/src/state/store.ts')
        const state = useDiagram.getState()
        state.updateBlock(email, { notes: 'Ticket 4451. Runbook https://runbook.internal/email key AKIA123' })
        state.updateEdge(charge, { label: 'docs at https://wiki.internal/payments', props: { secretToken: 'hunter2' } })
      }, { email: email.id, charge: charge.id })
    }
    await page.evaluate(async id => {
      const { useUi } = await import('/src/state/ui.ts')
      useUi.getState().select({ edges: [id] })
    }, charge.id)
    await page.locator('.lens-switch').getByText('Changes', { exact: true }).click()
    await page.locator('.changes-panel').getByText('Proposed change', { exact: false }).first().click()
    const dialog = page.getByRole('dialog', { name: 'Compare designs' })
    const field = dialog.getByRole('textbox', { name: 'Reply from the chat or agent' })
    if (width === 1440) {
      assert.equal(await dialog.getByRole('combobox', { name: 'Block or connection' }).inputValue(), `connection:${charge.id}`)
    }
    if (width === 390) {
      // The phone pass is view-only: a request can be prepared and a reply previewed, but nothing
      // of it can be accepted or applied.
      const requestText = dialog.getByRole('textbox', { name: 'Request text' })
      assert.equal(await dialog.getByRole('combobox', { name: 'Block or connection' }).inputValue(), `connection:${charge.id}`)
      await dialog.getByRole('combobox', { name: 'Property to change' }).selectOption('props.retries')
      await dialog.getByRole('textbox', { name: 'What do you want?' }).fill('Set the retries to zero')
      await dialog.getByRole('button', { name: 'Prepare the request' }).click()
      await requestText.waitFor()
      const shown = await requestText.inputValue()
      assert.ok(shown.includes('Task: Set the retries to zero'))
      assert.ok(shown.includes('Current value: 3'))
      assert.ok(/Base revision: sha256:[a-f0-9]{64}/.test(shown))
      const copies = await page.evaluate(() => window.testCopies.length)
      await dialog.getByRole('button', { name: 'Copy the request' }).click()
      await page.waitForFunction(n => window.testCopies.length === n, copies + 1)
      assert.equal(await page.evaluate(() => window.testCopies.at(-1)), shown)
      const revision = 'sha256:' + createHash('sha256').update(JSON.stringify(checkout, null, 2) + '\n').digest('hex')
      await field.fill('```json\n' + JSON.stringify({
        baseRevision: revision,
        proposal: { patchVersion: 1, operations: [{ op: 'update', target: 'connection', id: charge.id, changes: { props: { retries: 0 } } }] },
      }) + '\n```')
      await button('Preview proposal').click()
      const scopedReview = page.getByRole('region', { name: 'Proposed change' })
      await scopedReview.getByText(/Settles/).waitFor()
      assert.equal(await button('Accept').count(), 0)
      await dialog.getByText('This diagram is view-only.').waitFor()
      assert.deepEqual(await current(), checkout)
      // Clearing the request returns the handoff to its unrestricted form.
      await dialog.getByRole('button', { name: 'Change the request' }).click()
      assert.equal(await requestText.count(), 0)
    }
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
      if (!(await page.locator('.review__summary').isVisible())) await page.locator('#review-trigger').click()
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
    if (width === 1440) {
      // The scoped round trip (#1082): a request prepared from the selected connection, saved
      // replies, the refusals around them, a stale request refreshed, and an accepted change undone.
      await page.locator('.lens-switch').getByText('Changes', { exact: true }).click()
      await page.locator('.changes-panel').getByText('Proposed change', { exact: false }).first().click()
      const requestText = dialog.getByRole('textbox', { name: 'Request text' })
      const scopedReview = page.getByRole('region', { name: 'Proposed change' })
      await dialog.getByRole('combobox', { name: 'Block or connection' }).selectOption(`connection:${charge.id}`)
      const property = dialog.getByRole('combobox', { name: 'Property to change' })
      await property.locator('option[value="props.retries"]').waitFor({ state: 'attached' })
      await property.selectOption('props.retries')
      await dialog.getByRole('textbox', { name: 'What do you want?' }).fill('Set the retries to zero')
      await dialog.getByRole('button', { name: 'Prepare the request' }).click()
      await requestText.waitFor()
      const shown = await requestText.inputValue()
      assert.ok(shown.includes('Task: Set the retries to zero'))
      assert.ok(shown.includes('Current value: 3'))
      assert.ok(/Base revision: sha256:[a-f0-9]{64}/.test(shown))
      assert.ok(shown.includes('Untrusted diagram data'))
      assert.ok(shown.includes('[link omitted]'), 'the connection’s internal URL is not copied')
      for (const planted of ['hunter2', 'wiki.internal', 'runbook.internal', 'AKIA123', 'Ticket 4451']) {
        assert.ok(!shown.includes(planted), `the request leaves “${planted}” out`)
      }
      assert.ok(shown.length <= 6000)
      const copies = await page.evaluate(() => window.testCopies.length)
      await dialog.getByRole('button', { name: 'Copy the request' }).click()
      await page.waitForFunction(n => window.testCopies.length === n, copies + 1)
      assert.equal(await page.evaluate(() => window.testCopies.at(-1)), shown)
      await page.evaluate(() => { window.testCopyRefused = true })
      await dialog.getByRole('button', { name: 'Copy the request' }).click()
      await dialog.getByText(/would not allow the copy/).waitFor()
      assert.equal(await requestText.inputValue(), shown, 'the selectable text stays when the copy is refused')
      await page.evaluate(() => { window.testCopyRefused = false })
      const revision = 'sha256:' + createHash('sha256').update(JSON.stringify(await current(), null, 2) + '\n').digest('hex')
      const reply = (rev, operations) => JSON.stringify({ baseRevision: rev, proposal: { patchVersion: 1, operations } })
      const setRetries = value => [{ op: 'update', target: 'connection', id: charge.id, changes: { props: { retries: value } } }]
      const before = await current()
      // Prose around the fence, and more than one fenced block, are refused.
      await field.fill('Here you go:\n```json\n' + reply(revision, setRetries(0)) + '\n```\nThanks')
      await button('Preview proposal').click()
      await dialog.getByText(/words around the fenced/).waitFor()
      await field.fill('```json\n' + reply(revision, setRetries(0)) + '\n```\n```json\n' + reply(revision, setRetries(0)) + '\n```')
      await button('Preview proposal').click()
      await dialog.getByText(/more than one fenced/).waitFor()
      // A reply outside the requested scope is refused, naming the operation.
      await field.fill(reply(revision, [{ op: 'update', target: 'connection', id: charge.id, changes: { props: { timeoutMs: 500 } } }]))
      await button('Preview proposal').click()
      await dialog.getByText(/Operation 1 changes the property "timeoutMs", outside the requested scope/).waitFor()
      await field.fill(reply(revision, [...setRetries(0), { op: 'update', target: 'block', id: checkout.nodes[0].id, changes: { name: 'Agent rename' } }]))
      await button('Preview proposal').click()
      await dialog.getByText(/Operation 2 is not an update of the connection/).waitFor()
      await field.fill(reply(revision, [{ op: 'update', target: 'connection', id: 'no-such-connection', changes: { props: { retries: 0 } } }]))
      await button('Preview proposal').click()
      await dialog.getByText(/changes the connection "no-such-connection" instead/).waitFor()
      assert.deepEqual(await current(), before)
      // A saved fenced reply previews the change and the findings it settles.
      await field.fill('```json\n' + reply(revision, setRetries(0)) + '\n```')
      await button('Preview proposal').click()
      await scopedReview.getByText(/Settles/).waitFor()
      await scopedReview.getByText('3 → 0').waitFor()
      await scopedReview.getByText(/Unverified/).waitFor()
      assert.equal(await scopedReview.evaluate(el => el.scrollWidth <= el.clientWidth + 1), true)
      // A second edit during the preview leaves the current work intact.
      await page.evaluate(async id => {
        const { useDiagram } = await import('/src/state/store.ts')
        useDiagram.getState().updateEdge(id, { props: { retries: 2 } })
      }, charge.id)
      await scopedReview.getByText(/base diagram changed/).waitFor()
      assert.equal((await current()).edges.find(e => e.id === charge.id).props.retries, 2)
      // The old reply is refused as stale; the request is refreshed, never quietly rebased.
      await field.fill(reply(revision, setRetries(0)))
      await button('Preview proposal').click()
      await dialog.getByText(/Stale base revision/).waitFor()
      await dialog.getByText(/earlier revision of the diagram/).waitFor()
      const refreshedRevision = 'sha256:' + createHash('sha256').update(JSON.stringify(await current(), null, 2) + '\n').digest('hex')
      await dialog.getByRole('button', { name: 'Refresh the request' }).click()
      await page.waitForFunction(r => document.getElementById('proposal-request-text')?.value.includes(r), refreshedRevision)
      const refreshed = await requestText.inputValue()
      assert.ok(refreshed.includes('Current value: 2'))
      assert.notEqual(refreshed, shown)
      await field.fill(reply(refreshedRevision, setRetries(0)))
      await button('Preview proposal').click()
      await scopedReview.getByText(/Settles/).waitFor()
      // Accept, apply, and undo: the generated value stays unconfirmed, and one step puts it back.
      await dialog.getByRole('button', { name: 'Accept', exact: true }).first().click()
      await button('Apply to local draft (1)').click()
      await dialog.waitFor({ state: 'detached' })
      const after = await current()
      assert.equal(after.edges.find(e => e.id === charge.id).props.retries, 0)
      assert.equal(after.edges.find(e => e.id === charge.id).evidence.retries.origin, 'generated')
      await page.keyboard.press('Control+z')
      await page.waitForFunction(async id => {
        const { useDiagram } = await import('/src/state/store.ts')
        return useDiagram.getState().model.edges.find(e => e.id === id).props.retries === 2
      }, charge.id)
    }
    assert.deepEqual(errors, [])
    console.log(width, 'proposal review, scoped request round trip, local scope and evidence')
    await page.close()
  }
} finally {
  await browser?.close()
  await vite.close()
}
