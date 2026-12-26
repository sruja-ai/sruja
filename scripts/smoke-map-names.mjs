import assert from 'node:assert/strict'
import { openDiagrams } from './smoke-landing.mjs'
import { mapSaved } from './perf-seed.mjs'

export async function checkMapNames(browser, url) {
  for (const [width, height] of [[1024, 664], [375, 812]]) {
    const touch = width === 375
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: touch, reducedMotion: 'reduce' })
    page.setDefaultTimeout(5000)
    try {
      const saved = mapSaved()
      // Both rows have a question count and a review status competing for space.
      // Two retrying calls in sequence raise the invariant that earns the status mark.
      for (const { model } of saved.diagrams.slice(0, 2)) {
        const [a, b] = model.nodes
        model.nodes.push({ id: 'sink', name: 'Sink', type: 'service', props: {} })
        model.layout.sink = { x: 900, y: 600, w: 195, h: 78 }
        model.edges = [[a.id, b.id], [b.id, 'sink']].map(([from, to], index) => ({
          id: 'call-' + index, from, to, props: { call: 'sync', retries: 2, timeoutMs: index ? 1000 : 4000, idempotent: true, circuitBreaker: true },
        }))
      }
      saved.diagrams[1].name = 'UnusuallyLongChildNameWithNoSpaces'
      await page.addInitScript(data => {
        if (!localStorage.getItem('sruja')) localStorage.setItem('sruja', JSON.stringify(data))
        localStorage.setItem('sruja:tips', 'put away')
      }, saved)
      const activate = item => touch ? item.tap() : item.click()
      await page.goto(url)
      await openDiagrams(page)
      const rows = page.getByRole('treeitem')
      const root = rows.first()
      if (!touch) await root.hover()
      await activate(root.locator('.map-tree__more'))
      await activate(page.getByRole('menuitem', { name: 'Rename' }))
      const input = root.locator('input')
      await input.fill('Commerce overview')
      assert(await input.evaluate(el => el.clientWidth >= 140), 'rename field collapsed beside status')
      await input.press('Enter')
      await root.locator('.map-tree__line:focus').waitFor()
      await page.keyboard.press('ArrowDown')
      await rows.nth(1).locator('.map-tree__line:focus').waitFor()
      // The keyboard's own way to the actions of a row, and back to it.
      await page.keyboard.press('Shift+F10')
      await rows.nth(1).getByRole('menuitem', { name: 'Open' }).and(page.locator(':focus')).waitFor()
      await page.keyboard.press('ArrowDown')
      await rows.nth(1).getByRole('menuitem', { name: 'Rename' }).and(page.locator(':focus')).waitFor()
      await page.keyboard.press('Escape')
      await rows.nth(1).locator('.map-tree__line:focus').waitFor()
      await page.reload()
      await openDiagrams(page)
      for (const [i, name] of ['Commerce overview', saved.diagrams[1].name].entries()) {
        const row = rows.nth(i)
        // A row says its review state in one status icon, and the rest — its counts and its freshness among them — in the details beside it.
        await row.locator('.map-tree__status[data-status="!"]').waitFor()
        if (!touch) await row.hover()
        await activate(row.locator('.map-tree__more'))
        const said = await row.locator('.map-tree__metadata').innerText()
        await page.keyboard.press('Escape')
        assert(said.includes('CI blockers') && said.includes(name), `the row's details stand empty beside its status: “${said}”`)
        const title = row.locator('.map-tree__name')
        assert.equal(await title.textContent(), name)
        assert(await title.evaluate(el => el.clientWidth >= 110 && (el.scrollWidth <= el.clientWidth || getComputedStyle(el).textOverflow === 'ellipsis') && el.scrollHeight <= el.clientHeight), 'diagram name lacks room or an ellipsis')
      }
    } finally {
      await page.close()
    }
  }
}
