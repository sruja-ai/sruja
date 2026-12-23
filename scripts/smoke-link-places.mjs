import assert from 'node:assert/strict'

const ADDRESS = 'https://tracker.example.com/item/42'
const LABEL = 'PAY-42'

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
      const drawing = () => page.evaluate(() => {
        const saved = JSON.parse(localStorage.getItem('sruja'))
        return saved.diagrams.find((diagram) => diagram.id === saved.open).model
      })
      const before = await drawing()
      const act = (control) => (phone ? control.tap() : control.press('Enter'))
      const node = (id) => page.locator(`.react-flow__node[data-id="${id}"]`)
      const properties = page.getByRole('tab', { name: 'Properties' })
      const openProperties = async (id) => {
        if (phone) await node(id).tap()
        else {
          await node(id).focus()
          await node(id).press('Enter')
        }
        if (!(await properties.isVisible())) await act(page.getByRole('button', { name: /review panel/i }).first())
        await act(properties)
      }
      const places = page.getByRole('list', { name: `Also linked from for ${LABEL}` })
      const listed = () => places.getByRole('button').allInnerTexts()
      const onTheLink = () => page.waitForFunction((address) => document.activeElement?.dataset.link === address, ADDRESS)

      await openProperties(one.id)
      await places.waitFor()
      assert.deepEqual(await listed(), ['The diagram itself', other.name, connection], `${at}: the places listed for ${one.name}`)

      await act(places.getByRole('button', { name: other.name, exact: true }))
      await onTheLink()
      assert(await node(other.id).evaluate((drawn) => drawn.classList.contains('selected')), `${at}: ${other.name} is not selected`)
      assert.deepEqual(await listed(), ['The diagram itself', one.name, connection], `${at}: the places listed for ${other.name}`)
      await act(places.getByRole('button', { name: connection, exact: true }))
      await onTheLink()
      assert.deepEqual(await listed(), ['The diagram itself', one.name, other.name], `${at}: the places listed for the connection`)

      await act(places.getByRole('button', { name: 'The diagram itself' }))
      await onTheLink()
      assert.equal(await page.locator('.react-flow__node.selected, .react-flow__edge.selected').count(), 0, `${at}: something is still selected`)
      assert.deepEqual(await listed(), [one.name, other.name, connection], `${at}: the places listed for the diagram`)

      await act(page.getByRole('button', { name: `Show all 3 on the diagram, for ${LABEL}` }))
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
  }
}
