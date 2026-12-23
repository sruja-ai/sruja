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

const ONE = { url: ADDRESS, label: 'PAY-42' }
const SAVED_VIEW = { x: 20, y: 60, zoom: 1 }

/** Places and dependents out of sight: the view moves to them, both ends of a connection show, and none of it is saved. */
async function checkOutOfSight(browser, url, size) {
  for (const step of ['close', 'connection', 'dependent']) await outOfSightStep(browser, url, size, step)
}

async function outOfSightStep(browser, url, [width, height], step) {
  const at = `link impact out of sight at ${width}×${height}`
  const touch = width !== 1440
  const phone = width === 390
  const act = (control) => (touch ? control.tap() : control.press('Enter'))
  const saved = savedSystem()
  const [open] = saved.diagrams
  open.model = drawing([service('here', 'Here', { externalLinks: [ONE] }), service('left', 'Left end'), service('right', 'Right end'), service('caller', 'Far caller')], [
    { ...call('c1', 'left', 'right'), externalLinks: [ONE] },
    call('c2', 'caller', 'here'),
  ])
  Object.assign(open.model.layout, { here: { x: 0, y: 0, w: 200, h: 64 }, left: { x: 2400, y: 1400, w: 200, h: 64 }, right: { x: 3300, y: 1700, w: 200, h: 64 }, caller: { x: -1800, y: 1500, w: 200, h: 64 } })
  open.viewport = SAVED_VIEW
  saved.diagrams = [open]
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch })
  await context.addInitScript((value) => {
    if (!localStorage.getItem('sruja')) localStorage.setItem('sruja', value)
  }, JSON.stringify(saved))
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  const opener = page.getByRole('button', { name: 'What this link touches: PAY-42' })
  const sheet = page.getByRole('dialog', { name: 'What this link touches' })
  const openSheet = async () => {
    const here = page.locator('.react-flow__node[data-id="here"]')
    if (!touch) await here.focus()
    await act(here)
    const properties = page.getByRole('tab', { name: 'Properties' })
    if (!(await properties.isVisible())) await act(page.getByRole('button', { name: /review panel/i }).first())
    await act(properties)
    await act(opener)
    await sheet.waitFor()
  }
  const inSight = (ids) =>
    page.waitForFunction((wanted) => {
      const canvas = document.querySelector('.react-flow').getBoundingClientRect()
      return wanted.every((id) => {
        const { left, right, top, bottom } = document.querySelector(`.react-flow__node[data-id="${id}"]`).getBoundingClientRect()
        return left >= canvas.left && right <= canvas.right && top >= canvas.top && bottom <= canvas.bottom
      })
    }, ids)
  /** The wait is longer than the camera's move and the delay before a save. */
  const viewIsNotSaved = async (after) => {
    await page.waitForTimeout(1000)
    const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('sruja')).diagrams[0].viewport)
    assert.deepEqual(kept, SAVED_VIEW, `${at}: ${after} saved the view`)
  }
  try {
    await page.goto(url)
    await openSheet()
    if (step === 'close') {
      await act(sheet.getByRole('button', { name: 'Close' }))
      await sheet.waitFor({ state: 'hidden' })
      assert(await opener.evaluate((button) => button === document.activeElement), `${at}: Close did not give the focus back`)
    } else if (step === 'connection') {
      await act(sheet.getByRole('button', { name: 'Left end → Right end' }))
      await inSight(['left', 'right'])
      await viewIsNotSaved('going to a connection')
    } else {
      await act(sheet.getByRole('button', { name: /^Far caller/ }))
      await inSight(['caller'])
      await page.waitForFunction(() => document.activeElement?.matches('.react-flow__node.selected[data-id="caller"]'))
      if (phone) assert.equal(await page.getByRole('tab', { name: 'Properties' }).isVisible(), false, `${at}: the panel covers the block`)
      await viewIsNotSaved('going to a dependent')
    }
  } finally {
    await context.close()
  }
}

/** The sheet of a link lists its places in every diagram and what depends on them, opens a place, and gives the focus back. */
export async function checkLinkImpact(browser, url) {
  for (const size of SIZES) await checkOutOfSight(browser, url, size)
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
      await page.waitForFunction(() => document.activeElement?.matches('.react-flow__node.selected[data-id="web"]'))
      assert(!requests.some((request) => new URL(request).hostname === 'tracker.example.com'), `${at}: the address of the link was requested`)
    } finally {
      await context.close()
    }
  }
}
