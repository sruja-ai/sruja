import assert from 'node:assert/strict'

const ADDRESS = 'https://tracker.example.com/item/42'
const LINKS = [{ url: ADDRESS, label: 'PAY-42' }]
const SIZES = [[1440, 900], [390, 844], [844, 390]]

const service = (id, name, more = {}) => ({ id, type: 'service', name, props: {}, ...more })
const call = (id, from, to) => ({ id, from, to, props: { interaction: 'call', call: 'sync' } })
const drawing = (nodes, edges) => ({
  version: 1,
  nodes,
  edges,
  layout: Object.fromEntries(nodes.map((node, at) => [node.id, { x: 0, y: 110 * (nodes.length - 1 - at), w: 200, h: 64 }])),
  dismissed: [],
  packs: [{ id: 'core' }],
})

/** Two diagrams of one system with the same link: on Payments in the main one, and on Ledger inside it. */
function savedSystem() {
  const now = '2026-12-15T00:00:00.000Z'
  const diagram = (id, name, model, parent) => ({ id, name, model, viewport: { x: 60, y: 80, zoom: 0.6 }, savedAt: 1, systemId: 's1', parent })
  return {
    version: 3,
    open: 'main',
    prefs: {},
    systems: { s1: { id: 's1', name: 'Shop', rootDiagramId: 'main', createdAt: now, updatedAt: now } },
    diagrams: [
      diagram('main', 'Shop', drawing(
        [service('web', 'Storefront'), service('orders', 'Orders'), service('pay', 'Payments', { externalLinks: LINKS, opens: 'inside' })],
        [call('c1', 'web', 'orders'), call('c2', 'orders', 'pay')],
      ), null),
      diagram('inside', 'Payments, inside', drawing([service('batch', 'Batch'), service('ledger', 'Ledger', { externalLinks: LINKS })], [call('c3', 'batch', 'ledger')]), { diagramId: 'main', blockId: 'pay' }),
    ],
  }
}

/** The sheet of a link lists its places in every diagram and what depends on them, opens a place, and gives the focus back. */
export async function checkLinkImpact(browser, url) {
  for (const [width, height] of SIZES) {
    const at = `link impact at ${width}×${height}`
    const touch = width !== 1440
    const act = (control) => (touch ? control.tap() : control.press('Enter'))
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, reducedMotion: 'reduce' })
    await context.addInitScript((value) => {
      if (!localStorage.getItem('sruja')) localStorage.setItem('sruja', value)
    }, JSON.stringify(savedSystem()))
    const page = await context.newPage()
    page.setDefaultTimeout(8000)
    const requests = []
    page.on('request', (request) => requests.push(request.url()))
    try {
      await page.goto(url)
      const payments = page.locator('.react-flow__node[data-id="pay"]')
      if (!touch) await payments.focus()
      await act(payments)
      const properties = page.getByRole('tab', { name: 'Properties' })
      if (!(await properties.isVisible())) await act(page.getByRole('button', { name: /review panel/i }).first())
      await act(properties)

      const opener = page.getByRole('button', { name: 'What this link touches: PAY-42' })
      const sheet = page.getByRole('dialog', { name: 'What this link touches' })
      const attached = sheet.locator('section', { has: page.getByRole('heading', { name: 'Attached to (2)' }) })
      await act(opener)
      await attached.waitFor()
      assert.deepEqual(await attached.getByRole('button').allInnerTexts(), ['Payments', 'Ledger'], `${at}: the places`)
      const text = await sheet.innerText()
      assert(text.includes('in Payments, inside'), `${at}: a place does not say which diagram it is in`)
      assert.match(text, /Depends on them directly \(2\)[\s\S]*Orders[\s\S]*Batch[\s\S]*through other blocks \(1\)[\s\S]*Storefront/, `${at}: the dependents`)
      const overflow = await sheet.evaluate((card) => card.scrollWidth - card.clientWidth)
      assert(overflow <= 0, `${at}: the sheet is ${overflow}px too wide`)

      await page.keyboard.press('Escape')
      await sheet.waitFor({ state: 'hidden' })
      if (!touch) assert(await opener.evaluate((button) => button === document.activeElement), `${at}: the focus did not go back to the button`)

      await act(opener)
      await act(attached.getByRole('button', { name: 'Ledger' }))
      await sheet.waitFor({ state: 'hidden' })
      await page.locator('.react-flow__node[data-id="ledger"].selected').waitFor()
      await page.waitForFunction((address) => document.activeElement?.dataset.link === address, ADDRESS)

      await act(opener)
      await act(sheet.getByRole('button', { name: /^Storefront/ }))
      await sheet.waitFor({ state: 'hidden' })
      await page.locator('.react-flow__node[data-id="web"].selected').waitFor()
      assert(!requests.some((request) => new URL(request).hostname === 'tracker.example.com'), `${at}: the address of the link was requested`)
    } finally {
      await context.close()
    }
  }
}
