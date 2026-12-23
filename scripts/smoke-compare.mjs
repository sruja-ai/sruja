import assert from 'node:assert/strict'

const PROPOSAL = 'Orders with a dead letter queue'

/** The saved data with a second system beside the example: a copy of its root diagram with one block added, one removed and one renamed. */
function withProposal(saved) {
  const kept = JSON.parse(saved)
  const root = kept.diagrams.find((diagram) => diagram.id === kept.open)
  const { model } = structuredClone(root)
  const removed = model.edges[0].from
  const renamed = model.nodes.find((node) => node.id === model.edges[0].to)
  const names = { removed: model.nodes.find((node) => node.id === removed).name, before: renamed.name, after: `${renamed.name} v2` }
  renamed.name = names.after
  model.nodes = [...model.nodes.filter((node) => node.id !== removed), { id: 'queue99', type: 'queue', name: 'Dead letters', props: {} }]
  model.edges = model.edges.filter((edge) => edge.from !== removed && edge.to !== removed)
  delete model.layout[removed]
  // The example's flow and inside belong to the example: one names a connection taken out here, the other is not copied.
  delete model.flows
  for (const node of model.nodes) delete node.opens
  model.layout.queue99 = { x: 0, y: 600, w: 200, h: 64 }
  // Moving a block is no difference, so the walk moves one.
  model.layout[renamed.id].x += 40
  kept.systems.proposal = { ...kept.systems[root.systemId], id: 'proposal', name: PROPOSAL, rootDiagramId: 'proposal-root', lastOpenedDiagramId: 'proposal-root' }
  kept.diagrams.push({ ...root, id: 'proposal-root', name: PROPOSAL, model, systemId: 'proposal', parent: null })
  return { saved: JSON.stringify(kept), names }
}

/** Compare designs says what is drawn differently in another diagram, by keyboard on a desktop and by touch on a phone, and changes nothing. */
export async function checkCompare(browser, url) {
  const first = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await first.goto(`${url}?example=orders`)
  await first.locator('.react-flow__node').nth(6).waitFor()
  await first.waitForFunction(() => JSON.parse(localStorage.getItem('sruja') ?? '{}').diagrams?.some((diagram) => diagram.model.nodes.length === 7))
  const prepared = withProposal(await first.evaluate(() => localStorage.getItem('sruja')))
  await first.close()
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const at = `${width}px`
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: width === 390, reducedMotion: 'reduce' })
    await context.addInitScript((value) => {
      if (!localStorage.getItem('sruja')) localStorage.setItem('sruja', value)
    }, prepared.saved)
    const page = await context.newPage()
    page.setDefaultTimeout(10000)
    try {
      await page.goto(url)
      await page.locator('.react-flow__node').first().waitFor()
      const drawnBefore = await page.locator('.react-flow__node').count()
      const act = (control) => (width === 390 ? control.tap() : control.press('Enter'))
      await act(page.getByRole('button', { name: 'More', exact: true }))
      await act(page.getByRole('button', { name: /^Compare designs/ }))
      const dialog = page.getByRole('dialog', { name: 'Compare designs' })
      await act(dialog.getByRole('button', { name: PROPOSAL, exact: true }))

      const section = dialog.getByRole('region', { name: 'What is drawn differently' })
      const textOf = async (name) => (await section.getByRole('region', { name, exact: true }).innerText()).replace(/\s+/g, ' ')
      assert.match(await textOf(`Only in ${PROPOSAL}`), / 1 Dead letters \(Queue\)$/, `${at}: the added block`)
      const gone = await textOf('Only in this diagram')
      assert(gone.includes(` 2 ${prepared.names.removed} `) && gone.includes(`${prepared.names.removed} → ${prepared.names.before}`), `${at}: the removed block and its connection, in ${gone}`)
      assert.equal(
        await textOf('In both, set differently'),
        `In both, set differently 1 ${prepared.names.after} Name: ${prepared.names.before} here, ${prepared.names.after} in ${PROPOSAL}`,
        `${at}: the renamed block`,
      )
      const sideways = await dialog.evaluate((sheet) => [sheet, ...sheet.querySelectorAll('*')].filter((one) => one.scrollWidth > one.clientWidth + 1 && getComputedStyle(one).overflowX !== 'visible').map((one) => one.className))
      assert.deepEqual(sideways, [], `${at}: something in the sheet scrolls sideways`)

      await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'detached' })
      assert.equal(await page.locator('.react-flow__node').count(), drawnBefore, `${at}: comparing changed the open diagram`)
    } finally {
      await context.close()
    }
  }
}
