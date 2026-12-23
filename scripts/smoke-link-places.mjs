import assert from 'node:assert/strict'

const ADDRESS = 'https://tracker.example.com/item/42'
const LABEL = 'PAY-42'

const act = (page, phone, control) => (phone ? control.tap() : control.press('Enter'))

/** Selects a block and opens its properties. */
async function openProperties(page, phone, id) {
  const node = page.locator(`.react-flow__node[data-id="${id}"]`)
  if (!phone) await node.focus()
  await act(page, phone, node)
  const properties = page.getByRole('tab', { name: 'Properties' })
  if (!(await properties.isVisible())) await act(page, phone, page.getByRole('button', { name: /review panel/i }).first())
  await act(page, phone, properties)
}

/** What is saved of the open diagram, its view included. */
const keptOfOpen = (page) =>
  page.evaluate(() => {
    const kept = JSON.parse(localStorage.getItem('sruja'))
    const { model, viewport } = kept.diagrams.find((diagram) => diagram.id === kept.open)
    return { model, viewport }
  })

/** Places out of sight, in a diagram with an unrelated block far away: going to them moves the view and saves none of it, and Escape keeps the keyboard's place. */
async function checkOutOfSight(browser, url, { kept, one, other, far, connection, width, height }) {
  const at = `${width}px, out of sight`
  const phone = width === 390
  const spread = structuredClone(kept)
  const open = spread.diagrams.find((diagram) => diagram.id === spread.open)
  open.model.nodes.push({ id: 'distant1', type: 'service', name: 'Unrelated', props: {} })
  open.model.layout.distant1 = { x: 9000, y: 5000, w: 200, h: 64 }
  open.viewport = { x: 20, y: 60, zoom: 1 }
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: phone })
  await context.addInitScript((value) => {
    if (!localStorage.getItem('sruja')) localStorage.setItem('sruja', value)
  }, JSON.stringify(spread))
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  try {
    await page.goto(url)
    await page.locator('.react-flow__node').first().waitFor()
    const places = page.getByRole('list', { name: `Also linked from for ${LABEL}` })
    const place = (name) => places.getByRole('button', { name, exact: true })
    const inSight = (ids) => page.waitForFunction((wanted) => {
      const canvas = document.querySelector('.react-flow').getBoundingClientRect()
      return wanted.every((id) => {
        const { left, right, top, bottom } = document.querySelector(`.react-flow__node[data-id="${id}"]`).getBoundingClientRect()
        return left >= canvas.left && right <= canvas.right && top >= canvas.top && bottom <= canvas.bottom
      })
    }, ids)
    /** Fails if the view was saved. The wait is longer than the camera's move and the delay before a save. */
    const viewIsNotSaved = async (after) => {
      await page.waitForTimeout(1000)
      assert.deepEqual((await keptOfOpen(page)).viewport, open.viewport, `${at}: ${after} saved the view`)
    }
    const escapeKeepsPlace = async (after) => {
      await page.waitForFunction((address) => document.activeElement?.dataset.link === address, ADDRESS)
      await page.keyboard.press('Escape')
      await page.waitForFunction(() => document.querySelectorAll('.react-flow__node.selected, .react-flow__edge.selected').length === 0)
      assert.equal(await page.evaluate(() => document.activeElement?.id), 'tab-properties', `${at}: Escape after ${after} lost the focus`)
      await page.keyboard.press('Tab')
      assert(await page.evaluate(() => document.activeElement?.closest('#inspector-panel') !== null), `${at}: Tab after Escape and ${after} left the panel`)
    }

    await openProperties(page, phone, one.id)
    await act(page, phone, place(other.name))
    await inSight([other.id])
    await viewIsNotSaved('going to a block')
    if (!phone) {
      await escapeKeepsPlace('going to a block')
      await page.reload()
      await page.locator('.react-flow__node').first().waitFor()
      await openProperties(page, phone, one.id)
      await act(page, phone, place(connection))
      await inSight([one.id, far.id])
      await escapeKeepsPlace('going to a connection')
      await page.reload()
      await page.locator('.react-flow__node').first().waitFor()
      await openProperties(page, phone, one.id)
    }
    await act(page, phone, page.getByRole('button', { name: `Show all 3 on the diagram, for ${LABEL}` }))
    await inSight([one.id, other.id, far.id])
    await viewIsNotSaved('Show all')

    // A move made by hand is still saved.
    const canvas = await page.locator('.react-flow').boundingBox()
    if (!phone) {
      await page.mouse.move(canvas.x + canvas.width / 2, canvas.y + 150)
      await page.mouse.wheel(0, 120)
      await page.waitForFunction((before) => {
        const all = JSON.parse(localStorage.getItem('sruja'))
        return JSON.stringify(all.diagrams.find((diagram) => diagram.id === all.open).viewport) !== before
      }, JSON.stringify(open.viewport))
    }
  } finally {
    await context.close()
  }
}

/** A link used in several places lists them, goes to each and shows them all, by keyboard on a desktop and by touch on a phone, and changes nothing. */
export async function checkLinkPlaces(browser, url) {
  const first = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await first.goto(`${url}?example=orders`)
  await first.waitForFunction(() => JSON.parse(localStorage.getItem('sruja') ?? '{}').diagrams?.some((diagram) => diagram.model.nodes.length === 7))
  const kept = JSON.parse(await first.evaluate(() => localStorage.getItem('sruja')))
  await first.close()
  const { model } = kept.diagrams.find((diagram) => diagram.id === kept.open)
  const [joined] = model.edges
  const one = model.nodes.find((node) => node.id === joined.from)
  const other = model.nodes.findLast((node) => node.id !== joined.from && node.id !== joined.to && node.type !== 'group' && node.type !== 'note')
  const far = model.nodes.find((node) => node.id === joined.to)
  for (const holder of [one, other, joined, model]) holder.externalLinks = [{ url: ADDRESS, label: LABEL }]
  const connection = `${one.name} → ${far.name}`

  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const at = `${width}px`
    const phone = width === 390
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: phone, reducedMotion: 'reduce' })
    await context.addInitScript((value) => {
      if (!localStorage.getItem('sruja')) localStorage.setItem('sruja', value)
    }, JSON.stringify(kept))
    const page = await context.newPage()
    page.setDefaultTimeout(10000)
    try {
      await page.goto(url)
      await page.locator('.react-flow__node').first().waitFor()
      const drawing = async () => (await keptOfOpen(page)).model
      const before = await drawing()
      const node = (id) => page.locator(`.react-flow__node[data-id="${id}"]`)
      const places = page.getByRole('list', { name: `Also linked from for ${LABEL}` })
      const listed = () => places.getByRole('button').allInnerTexts()
      const onTheLink = () => page.waitForFunction((address) => document.activeElement?.dataset.link === address, ADDRESS)

      await openProperties(page, phone, one.id)
      await places.waitFor()
      assert.deepEqual(await listed(), ['The diagram itself', other.name, connection], `${at}: the places listed for ${one.name}`)

      await act(page, phone, places.getByRole('button', { name: other.name, exact: true }))
      await onTheLink()
      assert(await node(other.id).evaluate((drawn) => drawn.classList.contains('selected')), `${at}: ${other.name} is not selected`)
      assert.deepEqual(await listed(), ['The diagram itself', one.name, connection], `${at}: the places listed for ${other.name}`)
      await act(page, phone, places.getByRole('button', { name: connection, exact: true }))
      await onTheLink()
      assert.deepEqual(await listed(), ['The diagram itself', one.name, other.name], `${at}: the places listed for the connection`)

      await act(page, phone, places.getByRole('button', { name: 'The diagram itself' }))
      await onTheLink()
      assert.equal(await page.locator('.react-flow__node.selected, .react-flow__edge.selected').count(), 0, `${at}: something is still selected`)
      assert.deepEqual(await listed(), [one.name, other.name, connection], `${at}: the places listed for the diagram`)

      await act(page, phone, page.getByRole('button', { name: `Show all 3 on the diagram, for ${LABEL}` }))
      await page.waitForFunction(() => document.querySelectorAll('.react-flow__node.selected').length === 2 && document.querySelectorAll('.react-flow__edge.selected').length === 1)
      assert.equal(await page.locator('.inspector').isVisible(), !phone, `${at}: the panel over the canvas`)
      await page.waitForFunction((ids) => ids.every((id) => {
        const { left, right, top, bottom } = document.querySelector(`.react-flow__node[data-id="${id}"]`).getBoundingClientRect()
        return left >= 0 && right <= window.innerWidth && top >= 0 && bottom <= window.innerHeight
      }), [one.id, other.id, far.id])
      await page.keyboard.press('Escape')
      await page.waitForFunction(() => document.querySelectorAll('.react-flow__node.selected, .react-flow__edge.selected').length === 0)
      assert.deepEqual(await drawing(), before, `${at}: looking at the places changed the diagram`)
    } finally {
      await context.close()
    }
    await checkOutOfSight(browser, url, { kept, one, other, far, connection, width, height })
  }
}
