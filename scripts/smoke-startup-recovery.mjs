import assert from 'node:assert/strict'

const asSystem = (id, name, model) => {
  const layout = Object.fromEntries(model.nodes.map(({ id }) => [id, { x: 0, y: 0, w: 200, h: 64 }]))
  const drawing = { ...model, layout, dismissed: [], packs: [{ id: 'core', version: '1.0.0' }] }
  return {
    diagram: { id, name, model: drawing, viewport: { x: 0, y: 0, zoom: 1 }, savedAt: 1, systemId: `system-${id}`, parent: null },
    system: { id: `system-${id}`, name, rootDiagramId: id, createdAt: '', updatedAt: '' },
  }
}

const healthy = asSystem('healthy', 'Healthy system', { version: 1, nodes: [{ id: 'a', type: 'service', name: 'Healthy API', props: {} }], edges: [] })
const bad = asSystem('broken', 'Broken system', { version: 99, nodes: [{ id: 'b', type: 'service', name: 'Broken API', props: {} }], edges: [] })
const empty = asSystem('empty', 'Broken empty system', { version: 99, nodes: [], edges: [] })

const saved = (...list) => JSON.stringify({
  version: 3,
  open: list[0].diagram.id,
  prefs: { theme: 'dark' },
  diagrams: list.map(({ diagram }) => diagram),
  systems: Object.fromEntries(list.map(({ system }) => [system.id, system])),
})
const stash = saved(asSystem('kept', 'Saved earlier', { version: 1, nodes: [{ id: 'c', type: 'service', name: 'Older API', props: {} }], edges: [] }))

const cases = [
  { primary: '{"version":3,"diagrams":[', notice: 'An earlier unreadable copy is still kept', checker: true },
  { primary: saved(empty), notice: 'An empty diagram could not be opened', dark: true },
  { primary: saved(empty).replace('"version":3', '"version":2'), notice: 'An empty diagram could not be opened', legacy: true, dark: true },
  { primary: saved(bad, healthy), notice: 'It was left in storage', quota: true, dark: true },
]

const savedBytes = () => ['sruja', 'sruja:previous', 'sruja:unreadable'].map((key) => localStorage.getItem(key))
const checker = '**/assets/diagramReader-*.js'

async function checkRecovery(browser, url, width, scenario) {
  const context = await browser.newContext({ viewport: { width, height: 680 }, hasTouch: width === 320 })
  try {
    const page = await context.newPage()
    page.setDefaultTimeout(8_000)
    const pageErrors = []
    page.on('pageerror', (error) => pageErrors.push(error.message))
    await page.goto(new URL('favicon.svg', url).href)
    await page.evaluate(({ primary, earlier, quota }) => {
      localStorage.setItem('sruja', primary)
      localStorage.setItem('sruja:previous', quota ? primary : earlier)
      localStorage.setItem('sruja:unreadable', earlier)
      localStorage.setItem('sruja:tips', 'put away')
    }, { primary: scenario.primary, earlier: stash, quota: scenario.quota })
    const before = await page.evaluate(savedBytes)
    if (scenario.checker) await page.route(checker, (route) => route.abort())
    if (scenario.quota || scenario.legacy) {
      await page.addInitScript(({ quota, legacy }) => {
        const set = Storage.prototype.setItem
        Storage.prototype.setItem = function setDuringRecovery(key, value) {
          if ((quota && key === 'sruja:unreadable') ||
              (legacy && key.startsWith('sruja.backup.') && !sessionStorage.getItem('allowMigrationBackup'))) {
            throw new DOMException('Quota exceeded', 'QuotaExceededError')
          }
          set.call(this, key, value)
        }
      }, { quota: scenario.quota, legacy: scenario.legacy })
    }

    await page.goto(scenario.quota ? new URL('?system=system-broken&diagram=broken', url).href : url)
    const canvas = scenario.quota ? page.locator('.react-flow__node').filter({ hasText: 'Healthy API' }) : page.locator('.canvas-empty')
    const blocked = page.getByRole('alert').filter({ hasText: 'could not finish loading' })
    if (scenario.checker || scenario.legacy) {
      await canvas.or(blocked).waitFor()
      assert(await blocked.isVisible(), `expected the failure screen at ${width}px: ${scenario.notice}`)
      assert.deepEqual(await page.evaluate(savedBytes), before, 'startup changed saved bytes on the failure screen')
      if (scenario.checker) await page.unroute(checker)
      if (scenario.legacy) await page.evaluate(() => sessionStorage.setItem('allowMigrationBackup', 'true'))
      const reload = blocked.getByRole('button', { name: 'Reload' })
      if (width === 320) await reload.tap()
      else {
        await reload.focus()
        await page.keyboard.press('Enter')
      }
      await blocked.waitFor({ state: 'hidden' })
    }
    await canvas.or(blocked).waitFor()
    assert(await canvas.isVisible(), `startup stayed locked at ${width}px: ${scenario.notice}`)
    const notice = page.getByRole('region', { name: 'Messages' }).locator('.toast').filter({ hasText: scenario.notice })
    await notice.waitFor()
    if (scenario.legacy && await page.evaluate(() => localStorage.getItem('sruja.migrated-report-pending') !== null)) {
      const done = page.getByRole('dialog', { name: 'The report of the migration' }).getByRole('button', { name: 'Done' })
      if (width === 320) await done.tap()
      else {
        await done.focus()
        await page.keyboard.press('Enter')
      }
    }
    const box = await notice.boundingBox()
    assert(box && box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= 680, 'the recovery notice stands outside the viewport')
    const dismiss = notice.getByRole('button', { name: 'Dismiss this message' })
    if (width === 320) await dismiss.tap()
    else {
      await dismiss.focus()
      await page.keyboard.press('Enter')
    }
    await notice.waitFor({ state: 'hidden' })
    if (scenario.dark) assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark')

    await page.reload()
    await canvas.waitFor()
    const recovery = await page.evaluate(() => ({
      stash: localStorage.getItem('sruja:unreadable'),
      diagrams: JSON.parse(localStorage.getItem('sruja')).diagrams,
      open: JSON.parse(localStorage.getItem('sruja')).open,
    }))
    assert.equal(recovery.stash, stash, 'the older stash changed during recovery or reload')
    if (scenario.legacy) {
      const backups = await page.evaluate(() => Object.keys(localStorage)
        .filter((key) => key.startsWith('sruja.backup.'))
        .map((key) => localStorage.getItem(key)))
      assert(backups.includes(scenario.primary), 'the original legacy bytes were not backed up')
    }
    if (scenario.quota) {
      assert.equal(recovery.open, healthy.diagram.id, 'the old URL took startup back to the damaged diagram')
      assert.deepEqual(recovery.diagrams.find(({ id }) => id === bad.diagram.id), bad.diagram, 'the damaged diagram was changed or removed')
    } else {
      assert.equal(recovery.diagrams.length, 1, 'the blank workspace was not saved')
      assert.deepEqual(recovery.diagrams[0].model.nodes, [])
    }
    assert.deepEqual(pageErrors, [], 'recovery raised an uncaught browser error')
  } finally {
    await context.close()
  }
}

export async function checkStartupRecovery(browser, url) {
  for (const width of [1440, 320]) {
    for (const scenario of cases) await checkRecovery(browser, url, width, scenario)
  }
  process.stdout.write('Startup recovery: all four scenarios recover at desktop and phone widths.\n')
}
