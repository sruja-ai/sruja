import assert from 'node:assert/strict'
import { mapSaved, perfSaved } from './perf-seed.mjs'

export function similarNames() {
  const saved = mapSaved()
  const [diagram] = saved.diagrams
  saved.diagrams = [diagram]
  saved.systems = { [diagram.systemId]: saved.systems[diagram.systemId] }
  saved.prefs = { paletteOpen: false, panelOpen: false }
  const model = perfSaved().diagrams[0].model
  model.nodes = model.nodes.slice(1, 3)
  model.edges = [model.edges[1]]
  for (const [index, node] of model.nodes.entries()) {
    node.name = 'Order fulfilment '.repeat(12) + (index ? 'EAST' : 'WEST')
    node.props.instances = 1
  }
  diagram.model = model
  return saved
}

export async function checkReviewNames(browser, url) {
  const tab = browser.browserType().name() === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab'
  for (const viewport of [{ width: 400, height: 681 }, { width: 1440, height: 900 }]) {
    const page = await browser.newPage({ viewport, reducedMotion: 'reduce' })
    page.setDefaultTimeout(4000)
    const press = key => page.keyboard.press(key)
    const reach = async target => {
      await target.waitFor()
      for (let i = 0; i < 20; i++) {
        if (await target.evaluate(el => el === document.activeElement)) return
        await press(tab)
      }
      assert.fail('Review control unreachable by keyboard')
    }
    try {
      await page.addInitScript(data => {
        localStorage.setItem('sruja', JSON.stringify(data))
        localStorage.setItem('sruja:tips', 'put away')
      }, similarNames())
      await page.goto(url)
      await page.locator('.react-flow__node').first().waitFor()
      await reach(page.getByRole('button', { name: 'Skip to review' }))
      await press('Enter')
      for (const suffix of ['EAST', 'WEST']) {
        if (suffix === 'WEST') await page.addStyleTag({ content: '.review-block-name { font-size: 28px !important; line-height: 1.4 !important }' })
        await page.locator('.finding__main:focus').waitFor()
        const finding = page.locator('.finding').filter({ hasText: 'What happens when this instance dies?' }).filter({ hasText: suffix })
        await reach(finding.locator('.finding__main'))
        await press('Enter')
        await reach(finding.locator('.finding__open'))
        await press('Enter')
        const group = page.locator('[data-review-field]')
        const instances = group.getByLabel(/^Instances/).first()
        await page.locator('[data-review-field] input:focus').waitFor()
        assert(await instances.evaluate(el => el === document.activeElement))
        const name = group.locator('.review-block-name')
        assert((await name.innerText()).endsWith(suffix))
        const suffixVisible = () => name.evaluate(el => {
          const range = document.createRange()
          range.setEnd(el.firstChild, el.textContent.length)
          range.setStart(el.firstChild, el.textContent.length - 4)
          const box = range.getBoundingClientRect()
          const bounds = el.getBoundingClientRect()
          return box.top >= bounds.top - 1 && box.bottom <= bounds.bottom + 1 &&
            el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
        })
        await page.waitForFunction(el => el.scrollHeight > el.clientHeight && el.scrollTop === 0, await name.elementHandle())
        assert.equal(await suffixVisible(), false, 'Fixture must hide the suffix below three lines')
        await press('Shift+' + tab)
        assert(await name.evaluate(el => el === document.activeElement), 'Shift+Tab must reach the overflowing name')
        await press('End')
        await page.waitForFunction(() => {
          const el = document.activeElement
          return el.scrollTop + el.clientHeight >= el.scrollHeight - 1
        })
        assert(await suffixVisible(), 'End must reveal the distinguishing suffix')
        await press(tab)
        assert(await instances.evaluate(el => el === document.activeElement))
        await reach(group.getByRole('button', { name: 'Back to review' }))
        await press('Enter')
        await page.locator('.finding__main:focus').waitFor()
      }
    } finally {
      await page.close()
    }
  }
}
