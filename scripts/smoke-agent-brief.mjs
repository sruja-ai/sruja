// Run with the Vite editor on port 5288. All test drawings and responses are synthetic.
import { chromium } from 'playwright'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const browser = await chromium.launch()
const origin = 'http://localhost:5288'
try {
  for (const width of [1600, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 920 } })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.setDefaultTimeout(10000)
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async value => { window.copied = value } } })
    })
    await page.route('**/*', route => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.origin === origin) return route.continue()
      if (url.pathname === '/assistant' && request.method() === 'GET') {
        return route.fulfill({ headers: { 'access-control-allow-origin': origin }, json: { providers: [], mode: 'temporary' } })
      }
      if (request.method() === 'POST') errors.push('Unexpected external POST')
      return route.abort()
    })
    const btn = name => page.getByRole('button', { name, exact: true })
    await page.goto(origin)
    await page.locator('#empty-add-block').click()
    await page.locator('#quick-add-name').fill('Orders')
    await page.locator('#quick-add-name').press('Enter')
    await page.locator('.react-flow__node').first().waitFor()
    await page.evaluate(async () => {
      const { useDiagrams } = await import('/src/state/diagrams.ts')
      const { useDiagram } = await import('/src/state/store.ts')
      await useDiagrams.getState().importModel({ ...useDiagram.getState().model }, 'Current checkout')
    })
    await page.evaluate(async () => {
      const { useDiagram } = await import('/src/state/store.ts')
      const model = useDiagram.getState().model
      useDiagram.setState({ model: { ...model, decisions: [
        { id: 'internal-id', target: model.nodes[0].id, status: 'accepted', statement: 'Send receipts asynchronously.', context: 'private reason' },
      ] } })
    })
    if (width < 1600) await btn('More').click()
    await page.getByRole('button', { name: /^Ask AI/ }).click()
    const panel = page.getByRole('dialog', { name: 'Architecture assistant' })
    await btn('Draft a diagram').click()
    const input = panel.getByLabel('What should we design?')
    await input.fill('Queue receipts')
    await panel.getByLabel('Diagram context').selectOption('diagram')
    await btn('Copy prompt').click()
    const copied = () => page.evaluate(() => window.copied)
    assert.doesNotMatch(await copied(), /asynchronously|private reason|internal-id/)
    await panel.getByLabel('Include accepted decisions in scope').check()
    await panel.getByText(/The prompt or its context changed/).waitFor()
    await btn('Copy prompt').click()
    assert.match(await copied(), /Send receipts asynchronously/)
    assert.doesNotMatch(await copied(), /private reason|internal-id/)
    const comparison = panel.getByLabel('Compare with')
    await comparison.selectOption({ index: 1 })
    await btn('Copy prompt').click()
    assert.match(await copied(), /Related diagram/)
    await page.evaluate(async id => {
      const { setOrigin } = await import('/src/state/teamLinks.ts')
      setOrigin(id, { share: 'a'.repeat(16), version: 1 })
    }, await comparison.inputValue())
    await btn('Refresh preview').waitFor()
    assert.equal(await panel.getByText(/Preview full prompt/).count(), 0)
    await btn('Refresh preview').click()
    await btn('Copy prompt').click()
    assert.doesNotMatch(await copied(), /Related diagram/)
    const paste = panel.getByLabel('Paste proposal JSON')
    await paste.fill('not JSON')
    await panel.getByText(/Paste one Sruja/).waitFor()
    const draft = {
      title: 'Receipt design', proposal: 'Send receipts through a queue',
      blocks: [{ id: 'api', type: 'service', name: 'Orders API', source: 'src/orders.ts:42' }, { id: 'q', type: 'queue', name: 'Receipts' }],
      connections: [{ from: 'api', to: 'q', interaction: 'sends' }],
      checks: [{ blockType: 'queue', question: 'Check deduplication?', why: 'Retries can duplicate receipts' }],
    }
    await paste.fill(JSON.stringify(draft))
    await panel.getByText('Receipt design', { exact: true }).first().waitFor()
    assert.equal(await page.locator('.react-flow__node').count(), 1)
    await panel.locator('[name=draft-check]').uncheck()
    const download = page.waitForEvent('download')
    await btn('Download review notes').click()
    const file = await download
    assert.match(file.suggestedFilename(), /-review\.md$/)
    const notes = await readFile(await file.path(), 'utf8')
    assert.match(notes, /Decision pending/)
    assert.match(notes, /src\/orders\.ts:42/)
    assert.doesNotMatch(notes, /deduplication|private reason/)
    assert(await panel.evaluate(el => el.scrollWidth <= el.clientWidth))
    await btn('Open in Sruja').click()
    const receipt = page.locator('.react-flow__node').getByText('Receipts', { exact: true }).first()
    const resume = page.getByRole('button', { name: /^Resume diagram/ })
    await receipt.or(resume).first().waitFor()
    if (await resume.isVisible()) await resume.click()
    await receipt.waitFor()
    assert.deepEqual(errors, [])
    console.log('Prompt scope, stale check, paste, review download and separate import passed', width)
    await page.close()
  }
} finally { await browser.close() }
