// Exercise the public examples in the editor and the whole-system overview.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const vite = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false } })
let browser
try {
  await vite.listen()
  browser = await chromium.launch()
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const example = await browser.newPage({ viewport: { width, height }, hasTouch: width === 390, reducedMotion: 'reduce' })
    await example.goto(vite.resolvedUrls.local[0] + '?example=sruja&review=1')
    if (width === 390) {
      await example.locator('.ovpage__switch').tap()
      await example.locator('#review-trigger').tap()
    }
    // The home diagram includes the inbound Slack revocation event as well as outbound notices.
    const overlay = example.getByRole('checkbox', { name: 'Show assumptions on 31 items' })
    await overlay.waitFor()
    const labels = example.locator('.block__fact-assumed, .link__fact-assumed')
    assert.equal(await labels.count(), 0)
    const summary = await example.locator('.review__summary').innerText()
    await overlay.check()
    assert.equal(await example.locator('.block__fact-assumed').count(), 14)
    assert.equal(await example.locator('.link__fact-assumed').count(), 17)
    assert.equal(await example.locator('.review__summary').innerText(), summary)
    await overlay.uncheck()
    assert.equal(await labels.count(), 0)
    // A manual code check can only consume a reply for the current set of diagram items.
    await example.getByRole('button', { name: 'Changes', exact: true }).first().click()
    await example.getByRole('button', { name: /Check against code/ }).first().click()
    const dialog = example.getByRole('dialog', { name: 'Check against code' })
    const target = (id) => dialog.locator('input[name="code-target"][value="' + id + '"]')
    await target('upload').check()
    const prompt = dialog.locator('textarea[name="code-prompt"]')
    const request = async () => JSON.parse((await prompt.inputValue()).split('\n').find(line => line.startsWith('{"request":'))).request
    const original = await request()
    await target('team').check()
    const reply = dialog.locator('textarea[name="code-reply"]')
    const findings = [
      { target: 'upload', status: 'supported', file: 'src/io/shareRequest.ts', line: 101, reason: '60 seconds' },
      { target: 'team', status: 'inconclusive', reason: 'Check the active backup schedule.' },
    ]
    await reply.fill(JSON.stringify({ request: original, findings }))
    await dialog.getByRole('alert').waitFor()
    await reply.fill(JSON.stringify({ request: await request(), findings }))
    await dialog.getByText('src/io/shareRequest.ts:101').waitFor()
    assert.match(await dialog.getByRole('article').first().innerText(), /Inconclusive/)
    await target('team').uncheck()
    assert.equal(await dialog.getByRole('article').count(), 0)
    await example.evaluate(async () => {
      const { setOrigin } = await import('/src/state/teamLinks.ts')
      const { useDiagrams } = await import('/src/state/diagrams.ts')
      setOrigin(useDiagrams.getState().id, { share: 'abcdefghijklmnop', version: 1 })
    })
    await dialog.getByText(/approved MCP/).waitFor()
    assert.equal(await prompt.count(), 0)
    await example.evaluate(async () => {
      const { forgetOrigin } = await import('/src/state/teamLinks.ts')
      const { useDiagrams } = await import('/src/state/diagrams.ts')
      forgetOrigin(useDiagrams.getState().id)
    })
    await dialog.getByRole('button', { name: 'Close', exact: true }).click()

    // Only an explicit save keeps a self-assessment. A review reference never confirms the diagram.
    const models = () => example.evaluate(() => JSON.parse(localStorage.getItem('sruja')).diagrams.map(d => d.model))
    const before = await models()
    const assess = example.getByRole('button', { name: /Architecture maturity/ }).first()
    await assess.click()
    const assessment = example.getByRole('dialog', { name: 'Architecture maturity' })
    const components = assessment.getByRole('article', { name: 'Components' })
    await components.waitFor()
    assert.equal(await assessment.getByText('Designed', { exact: true }).count(), 3)
    assert.match(await components.innerText(), /14 items · 14 with assumptions/)
    await components.getByText('Record evidence for Reviewed').click()
    const report = components.getByRole('button', { name: 'Report Reviewed' })
    assert.ok(await report.isDisabled())
    await components.locator('textarea').fill('Fixture review with unresolved assumptions')
    await report.click()
    await components.getByText('Reviewed (self-reported)', { exact: true }).first().waitFor()
    assert.match(await components.innerText(), /14 with assumptions/)
    await example.keyboard.press('Escape')
    await assess.click()
    await components.waitFor()
    assert.equal(await assessment.getByText('Designed', { exact: true }).count(), 3)
    const save = assessment.getByRole('button', { name: 'Save assessment' })
    await save.click()
    await assessment.getByText('Assessment history (1)').click()
    await assessment.getByText('Clear assessment history').click()
    await components.getByText('Record evidence for Reviewed').click()
    await components.locator('textarea').fill('First local reference')
    assert.ok(await assessment.getByRole('button', { name: 'Copy assessment' }).isDisabled())
    await report.click()
    await save.click()
    await assessment.getByText('Assessment history (2)').click()
    await assessment.getByText('Clear assessment history').waitFor()
    await assessment.getByText('Designed → Reviewed', { exact: true }).waitFor()
    await example.keyboard.press('Escape')
    await assess.click()
    await components.getByText(/First local reference/).waitFor()
    assert.ok(await save.isDisabled())
    assert.deepEqual(await models(), before)
    assert.equal(await example.evaluate(() => localStorage.getItem('sruja').includes('First local reference')), false)
    await example.keyboard.press('Escape')
    await example.getByRole('button', { name: 'Review panel', exact: true }).click()
    await example.locator('#topbar-overview').click()
    const overview = example.getByRole('region', { name: 'Architecture overview' })
    await overview.getByText('1 area changed').waitFor()
    assert.match(await overview.innerText(), /14 blocks · 17 connections · 31 items with assumptions/)
    assert.equal((await overview.innerText()).includes('First local reference'), false)
    await overview.getByRole('button', { name: /Architecture maturity/ }).click()
    await components.getByText(/First local reference/).waitFor()
    await components.getByText('Undo last stage').click()
    await save.click()
    await assessment.getByText('Assessment history (3)').waitFor()
    await example.keyboard.press('Escape')
    await overview.getByRole('button', { name: 'All questions' }).click()
    await example.locator('#overview-panel-review').waitFor()
    await example.locator('#overview-tab-home').click()
    await overview.getByRole('button', { name: 'Review now' }).click()
    await example.locator('.react-flow__node.selected').first().waitFor()
    assert.deepEqual(await models(), before)
    await example.close()

    for (const [id, total, local] of [
      ['payments-platform', '23 questions in 35 places', '2 questions in 4 places'],
      ['hospital-appointments', '25 questions in 70 places', '25 questions in 70 places'],
    ]) {
      const page = await browser.newPage({ viewport: { width, height }, hasTouch: width === 390, reducedMotion: 'reduce' })
      page.setDefaultTimeout(5000)
      const errors = []
      page.on('pageerror', e => errors.push(e.message))
      await page.goto(vite.resolvedUrls.local[0] + '?example=' + id)
      if (width === 390) await page.locator('.ovpage__switch').tap()
      const status = page.locator('.statusbar')
      if (width === 390 && id === 'payments-platform') {
        // The phone labels questions outside this diagram separately from the Review action.
        const other = status.locator('.statusbar__system')
        await other.filter({ hasText: '21 questions in other diagrams' }).waitFor()
        for (const phoneWidth of [320, 390]) {
          await page.setViewportSize({ width: phoneWidth, height })
          assert(await status.evaluate(el => el.offsetHeight <= 78), 'Status took an extra row at ' + phoneWidth)
          assert(await other.isVisible())
          assert((await status.innerText()).includes(local))
        }
        assert.equal(await other.getAttribute('title'), total + ' in the whole system (' + local + ' in this diagram).')
      } else {
        await status.filter({ hasText: total }).waitFor()
      }
      assert((await status.innerText()).includes(local))
      const questions = page.locator('.lens-switch').getByRole('button', { name: 'Review', exact: true })
      assert.equal(await questions.getAttribute('aria-pressed'), 'false')
      assert.equal(await questions.innerText(), 'Review ' + local.split(' ')[0])
      const marks = page.locator('.block__badge, .link__badge, .opens-marker__counts, .block--assumed, .link__fact-underline, [class*="__fact-"]')
      assert.equal(await marks.count(), 0)
      assert.equal(await page.locator('.review__summary').count(), 0)
      await questions.press('Enter')
      assert.equal(await questions.getAttribute('aria-pressed'), 'true')
      await marks.first().waitFor({ state: 'attached' })
      await questions.press('Space')
      assert.equal(await questions.getAttribute('aria-pressed'), 'false')
      assert.equal(await marks.count(), 0)
      await page.reload()
      await page.locator('#review-trigger').waitFor()
      assert.equal(await questions.getAttribute('aria-pressed'), 'false')
      if (width === 390) await page.locator('#review-trigger').tap()
      else await page.locator('#review-trigger').click()
      assert.equal(await questions.getAttribute('aria-pressed'), 'true')
      await page.locator('.review__summary').filter({ hasText: local }).waitFor()
      await page.reload()
      await page.locator('.lens-switch [aria-pressed=true]').filter({ hasText: 'Review' }).waitFor()
      await marks.first().waitFor({ state: 'attached' })
      await page.getByText('Whole system', { exact: true }).first().click()
      await page.locator('.review__summary').filter({ hasText: total }).waitFor()
      await page.getByRole('button', { name: 'Review panel', exact: true }).click()
      const diagrams = page.locator('#diagrams-toggle')
      if (await diagrams.getAttribute('aria-expanded') === 'false') await diagrams.click()
      await page.locator('.map-panel__hint').filter({ hasText: total }).waitFor()
      await page.locator('.map-tree__name').first().waitFor()
      if (width === 390) {
        await page.locator('#map-filter:focus').waitFor()
        await page.keyboard.press('Escape')
        await page.locator('.diagram-sidebar').waitFor({ state: 'hidden' })
      }
      await page.getByRole('button', { name: /^(System overview|Overview)$/i }).first().click()
      const tab = page.locator('.ovpage__tab').filter({ hasText: 'Review' })
      assert.equal(await tab.locator('.ovpage__tab-count').getAttribute('title'), total)
      await tab.click()
      await page.locator('.overview__questions').filter({ hasText: total }).waitFor()
      assert.deepEqual(errors, [])
      console.log(width, id, total)
      await page.close()
    }
  }
} finally {
  await browser?.close()
  await vite.close()
}
