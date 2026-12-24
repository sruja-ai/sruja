import assert from 'node:assert/strict'

/*
 * The words of every button of the Properties panel stay inside its border (#646), however narrow the panel is and with the
 * text at twice its size. A button was one line tall, and one whose words wrap to two had them written over its border.
 */

const LONG_NAME = 'Settlement and reconciliation of the northern region'
/** What is selected: where to press it, and the one button whose words are longer than a line. */
const SELECTED = [
  ['team', { x: 12, y: 245 }, 'Take the group away, keep the blocks'],
  ['other', { x: 105, y: 32 }, `Open “${LONG_NAME}”`],
]

const at = '2026-12-24T00:00:00.000Z'
const block = (id, name, more = {}) => ({ id, type: 'service', name, props: {}, ...more })
const model = (nodes, layout) => ({ version: 1, level: 'containers', packs: [{ id: 'core', version: '1.0.0' }], nodes, edges: [], layout, dismissed: [] })
const SEED = {
  version: 3,
  open: 'root',
  prefs: {},
  diagrams: [
    {
      id: 'root', name: 'Root', savedAt: Date.parse(at), systemId: 'root', parent: null, viewport: { x: 40, y: 80, zoom: 1 },
      model: model(
        [{ id: 'team', type: 'group', name: 'Team', props: {} }, block('api', 'API', { parent: 'team' }), block('db', 'Store', { parent: 'team' }), block('other', 'Stand-in', { opens: 'far', standIn: true })],
        { team: { x: 0, y: 0, w: 300, h: 260 }, api: { x: 40, y: 50, w: 210, h: 64 }, db: { x: 40, y: 150, w: 210, h: 64 }, other: { x: 0, y: 300, w: 210, h: 64 } },
      ),
    },
    { id: 'far', name: LONG_NAME, savedAt: Date.parse(at), systemId: 'far', parent: null, viewport: { x: 0, y: 0, zoom: 1 }, model: model([block('far-one', 'Far')], { 'far-one': { x: 0, y: 0, w: 210, h: 64 } }) },
  ],
  systems: Object.fromEntries(['root', 'far'].map((id) => [id, { id, name: id, rootDiagramId: id, createdAt: at, updatedAt: at }])),
  lastOpenedSystemId: 'root',
}

/** Every button of the panel with words that stand outside its border, and how tall each button is. */
const measured = (page) =>
  page.locator('#inspector-panel .button').evaluateAll((buttons) =>
    buttons.map((button) => {
      const box = button.getBoundingClientRect()
      const range = document.createRange()
      range.selectNodeContents(button)
      const lines = [...range.getClientRects()]
      return {
        words: button.textContent.trim(),
        tall: box.height,
        outside: lines.some((line) => line.top < box.top + 1 || line.bottom > box.bottom - 1 || line.left < box.left + 1 || line.right > box.right - 1),
      }
    }),
  )

/** Doubles every size of type the interface is set in, as a browser that enlarges only the text does. */
const doubleText = (page) =>
  page.evaluate(() => {
    const root = getComputedStyle(document.documentElement)
    for (const step of ['xs', 's', 'm', 'l', 'xl', '2xl', '3xl']) document.documentElement.style.setProperty(`--text-${step}`, `${parseFloat(root.getPropertyValue(`--text-${step}`)) * 2}px`)
  })

/** Opens the properties of a group and of a stand-in for a diagram with a long name, at each size, and measures every button. */
export async function checkPanelButtons(browser, url) {
  for (const [width, height] of [[1440, 900], [1280, 800], [390, 844]]) {
    for (const [id, position, long] of SELECTED) await measure(browser, url, { width, height }, id, position, long)
  }
}

async function measure(browser, url, viewport, id, position, long) {
  const { width } = viewport
  const phone = width === 390
  const context = await browser.newContext({ viewport, hasTouch: phone, isMobile: phone, reducedMotion: 'reduce' })
  await context.addInitScript((saved) => localStorage.setItem('sruja', saved), JSON.stringify(SEED))
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  const press = (control, options) => (phone ? control.tap(options) : control.click(options))
  try {
    await page.goto(url)
    await press(page.locator(`.react-flow__node[data-id="${id}"]`), { position })
    const properties = page.getByRole('tab', { name: 'Properties', exact: true })
    if (!(await properties.isVisible())) await press(page.getByRole('button', { name: /review panel/i }).first())
    await press(properties)
    await page.getByRole('button', { name: long, exact: true }).waitFor()
    const usual = await measured(page)
    assert.deepEqual(usual.filter((one) => one.outside), [], `${width}px: words stand outside a button`)
    const oneLine = phone ? 44 : 32
    assert.deepEqual(usual.filter((one) => one.words !== long && one.tall !== oneLine), [], `${width}px: a button of one line is not ${oneLine} tall`)
    await doubleText(page)
    assert.deepEqual((await measured(page)).filter((one) => one.outside), [], `${width}px, text at 200%: words stand outside a button`)
    console.log(`Buttons of Properties at ${width}px, with “${long}”: ${usual.length} hold their words, also with the text at 200%.`)
  } finally {
    await context.close()
  }
}
