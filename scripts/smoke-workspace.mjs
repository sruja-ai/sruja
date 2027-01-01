// Run after vite build. Set WORKSPACE_SCREENSHOTS to a directory for desktop and phone captures.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { preview } from 'vite'

const server = await preview({ configFile: false, base: '/editor/', preview: { host: '127.0.0.1', port: 0 } })
let browser
try {
  browser = await chromium.launch()
  for (const [width, height] of [[1440, 900], [390, 844], [320, 640]]) {
    const phone = width < 600
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: phone, reducedMotion: 'reduce' })
    page.setDefaultTimeout(12_000)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    const activate = locator => phone ? locator.tap() : locator.click()
    const checkLayout = async (region, name) => {
      const clipped = await region.evaluate(root => [root, ...root.querySelectorAll('button')].filter(element => {
        const rect = element.getBoundingClientRect()
        return rect.left < -1 || rect.right > window.innerWidth + 1 || element.scrollWidth > element.clientWidth + 1
      }).map(element => element.innerText))
      assert.deepEqual(clipped, [], name + ' overflows at ' + width)
      const folder = process.env.WORKSPACE_SCREENSHOTS
      if (folder) await page.screenshot({ path: join(folder, name + '-' + width + '.png') })
    }

    await page.goto(server.resolvedUrls.local[0] + '?example=sruja')
    if (!phone) await activate(page.locator('#topbar-overview'))
    const overview = page.getByRole('region', { name: 'Architecture overview' })
    const allChanges = overview.getByRole('button', { name: 'All changes' })
    await allChanges.waitFor()
    assert.equal(await page.getByRole('group', { name: 'Navigation', exact: true }).count(), 0)
    const systems = page.getByRole('button', { name: 'All systems', exact: true })
    await systems.waitFor()
    const tabs = page.getByRole('tablist', { name: 'Parts of the overview' })
    assert.deepEqual(await tabs.getByRole('tab').evaluateAll(items => items.slice(0, 3).map(item => {
      const tab = item.getBoundingClientRect()
      const row = item.parentElement.getBoundingClientRect()
      return tab.left >= row.left && tab.right <= row.right ? item.firstChild.textContent : 'clipped'
    })), ['Overview', 'Review', 'Changes'])
    await checkLayout(overview, 'overview')
    await activate(allChanges)
    const changes = page.getByRole('tabpanel', { name: 'Changes' })
    for (const name of ['Plan and assess', 'Compare and apply', 'History']) {
      await changes.getByRole('heading', { name, exact: true }).waitFor()
    }
    await page.getByRole('tab', { name: 'Changes', selected: true }).waitFor()
    assert.equal(await page.evaluate(() => document.activeElement.id), 'overview-tab-changes')
    await checkLayout(changes, 'changes')

    await activate(changes.getByRole('button', { name: /^Check against code/ }))
    const dialog = page.getByRole('dialog', { name: 'Check against code' })
    await activate(dialog.getByRole('button', { name: 'Close', exact: true }))
    await dialog.waitFor({ state: 'hidden' })
    await changes.waitFor()
    await activate(page.getByRole('tab', { name: 'Overview', exact: true }))
    await allChanges.waitFor()
    await activate(systems)
    await page.getByRole('dialog', { name: 'All systems' }).waitFor()
    await page.keyboard.press('Escape')
    await allChanges.waitFor()
    assert.deepEqual(errors, [])
    console.log(width, 'Overview → Changes → Check against code → Changes → Overview passed')
    await page.close()
  }
} finally {
  await browser?.close()
  await server.close()
}
