import assert from 'node:assert/strict'
import { mapSaved, perfSaved } from './perf-seed.mjs'

export async function checkRetryReview(browser, url) {
  for (const width of [1280, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 844 }, reducedMotion: 'reduce', hasTouch: width < 500 })
    page.setDefaultTimeout(4000)
    try {
      const saved = mapSaved()
      const parent = saved.diagrams[0]
      const model = perfSaved().diagrams[0].model
      model.nodes = model.nodes.slice(1, 3)
      model.edges = [model.edges[1]]
      delete model.edges[0].props.retries
      model.layout = { p1: { x: 0, y: 0, w: 180, h: 80 }, p2: { x: 400, y: 0, w: 180, h: 80 } }
      parent.model = model
      parent.viewport = { x: 20, y: 180, zoom: width < 500 ? 0.6 : 1 }
      saved.diagrams = [parent]
      saved.systems = { [parent.systemId]: saved.systems[parent.systemId] }
      saved.prefs = { panelOpen: width > 500, paletteOpen: false }
      await page.addInitScript(data => {
        if (!localStorage.getItem('sruja')) localStorage.setItem('sruja', JSON.stringify(data))
        localStorage.setItem('sruja:tips', 'put away')
      }, saved)
      await page.goto(url)
      const line = await page.locator('.link__hit').boundingBox()
      const x = line.x + line.width * 0.25
      const y = line.y + line.height / 2
      if (width < 500) await page.touchscreen.tap(x, y)
      else await page.mouse.click(x, y)
      const count = page.getByLabel('Retries', { exact: true })
      const details = page.locator('.field-with-evidence .retry-review')
      await details.locator('summary').click()
      await page.getByLabel('Question or finding').fill('Does the provider retry?')
      await page.getByText('Save open question', { exact: true }).click()
      for (const [value, action] of [['3', 'Save assumption'], ['0', 'Verify 0 retries']]) {
        await count.fill(value)
        await count.press('Enter')
        await page.getByRole('button', { name: action, exact: true }).click()
      }
      assert.equal(await details.locator('li').count(), 3)
      const box = await details.boundingBox()
      assert(box.x >= 0 && box.x + box.width <= width + 1)
      await page.getByRole('button', { name: 'Design questions' }).click()
      await page.getByText('Add a design question', { exact: true }).click()
      const add = page.locator('details').filter({ hasText: 'Add a design question' }).last()
      await add.getByLabel('Question or finding').fill('Is this operation safe to repeat?')
      await add.getByText('Save question', { exact: true }).click()
      await page.getByText('Open question · Is this operation safe to repeat?', { exact: true }).click()
      const question = page.locator('.retry-review').filter({ hasText: 'Is this operation safe to repeat?' })
      await question.getByLabel('Question or finding').fill('The contract guarantees it.')
      await question.getByText('Resolve', { exact: true }).click()
      await question.getByText('Reopen', { exact: true }).click()
      await page.waitForFunction(() => JSON.parse(localStorage.getItem('sruja')).diagrams[0].model.edges[0].evidence?.['@question/1']?.reviewHistory?.length === 3)
      await page.locator('#tab-review').click()
      await page.getByText('Open investigations (1)', { exact: true }).click()
      await page.getByRole('button', { name: /Is this operation safe to repeat/ }).click()
      await question.getByLabel('Question or finding').waitFor()
      await page.reload()
      await page.locator('.link__hit').waitFor({ state: 'attached' })
      const retry = await page.evaluate(() => JSON.parse(localStorage.getItem('sruja')).diagrams[0].model.edges[0])
      assert.equal(retry.props.retries, 0)
      assert.equal(retry.evidence['@question/1'].certainty, 'unknown')
      assert.deepEqual(retry.evidence.retries.reviewHistory.map(row => row.state), ['unknown', 'assumed', 'verified'])
    } catch (error) {
      console.error(width, (await page.locator('body').innerText()).slice(-600))
      throw error
    } finally {
      await page.close()
    }
  }
}
