import assert from 'node:assert/strict'
import { resumeIfLanded } from './smoke-landing.mjs'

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
  // The same work seen on a phone with the marked blocks at the top of the canvas, where the banner comes to stand.
  const at = root.model.layout[removed]
  const onPhone = structuredClone(kept)
  onPhone.diagrams.find((diagram) => diagram.id === kept.open).viewport = { x: 30 - at.x * 0.34, y: 60 - at.y * 0.34, zoom: 0.34 }
  return { saved: JSON.stringify(kept), savedOnPhone: JSON.stringify(onPhone), names }
}

/** Compare designs says what is drawn differently in another diagram, by keyboard on a desktop and by touch on a phone, and changes nothing. */
export async function checkCompare(browser, url) {
  const first = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await first.goto(`${url}?example=orders`)
  await first.locator('.react-flow__node').nth(6).waitFor()
  await first.waitForFunction(() => JSON.parse(localStorage.getItem('sruja') ?? '{}').diagrams?.some((diagram) => diagram.model.nodes.length === 7))
  const prepared = withProposal(await first.evaluate(() => localStorage.getItem('sruja')))
  // The example alone holds only its own inside, which is no other design, so the sheet says how to get one.
  await first.getByRole('button', { name: 'More', exact: true }).click()
  await first.getByRole('button', { name: /^Compare designs/ }).click()
  const alone = first.getByRole('dialog', { name: 'Compare designs' })
  await alone.getByText(/duplicate this diagram and change the copy/).waitFor()
  assert.equal(await alone.locator('.compare__choice').count(), 0, 'the inside of a block is offered as another design')
  await first.close()
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const at = `${width}px`
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: width === 390, reducedMotion: 'reduce' })
    await context.addInitScript((value) => {
      if (!localStorage.getItem('sruja')) localStorage.setItem('sruja', value)
    }, width === 390 ? prepared.savedOnPhone : prepared.saved)
    const page = await context.newPage()
    page.setDefaultTimeout(10000)
    try {
      await page.goto(url)
      // The prepared save may hold no view of its own, so a phone opens the overview first (#932); the walk resumes the drawing.
      await resumeIfLanded(page)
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

      const banner = page.getByRole('group', { name: `Comparison with ${PROPOSAL}` })
      const marked = (mark) => page.locator(`.react-flow__node.is-${mark}`)
      await act(section.getByRole('button', { name: 'Show on the diagram' }))
      await dialog.waitFor({ state: 'detached' })
      await banner.waitFor()
      assert.equal((await banner.innerText()).replace(/\s+/g, ' '), `Compared with ${PROPOSAL} 2 only here 1 set differently 1 only there, not drawn here Back to comparison Stop`, `${at}: the banner`)
      assert(await banner.evaluate((shown) => shown === document.activeElement), `${at}: the banner did not take the focus`)
      assert.match(await marked('only-here').getAttribute('aria-label'), new RegExp(`^${prepared.names.removed}, .*only in this design`), `${at}: the block that is only here`)
      assert.match(await marked('changed').getAttribute('aria-label'), new RegExp(`^${prepared.names.before}, .*set differently in the other design`), `${at}: the changed block`)
      assert.equal(await page.locator('.link__difference').count(), 1, `${at}: the marked connection`)
      assert((await page.locator('.react-flow__node.is-dimmed').count()) > 0, `${at}: nothing is dimmed`)
      // Every marked block is brought into the window, clear of the banner.
      await page.waitForFunction(() => [...document.querySelectorAll('.react-flow__node.is-only-here, .react-flow__node.is-changed')].every((node) => {
        const { left, right, top } = node.getBoundingClientRect()
        return left >= 0 && right <= window.innerWidth && top >= document.querySelector('.comparison-banner').getBoundingClientRect().bottom
      }))
      const box = await banner.boundingBox()
      assert(box.x >= 0 && box.x + box.width <= width, `${at}: the banner leaves the window`)

      // Back to the comparison reopens it on the same design, and closing it leaves the marks.
      await act(banner.getByRole('button', { name: 'Back to comparison' }))
      await section.waitFor()
      await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'detached' })
      assert.equal(await marked('only-here').count(), 1, `${at}: closing the sheet ended the marks`)
      if (width === 390) await banner.getByRole('button', { name: 'Stop' }).tap()
      else await page.keyboard.press('Escape')
      await banner.waitFor({ state: 'detached' })
      assert.equal(await page.locator('.is-only-here, .is-changed, .is-dimmed, .link__difference').count(), 0, `${at}: a mark is left`)
      if (width === 1440) assert(await page.evaluate(() => document.activeElement?.closest('main.app__canvas') !== null), `${at}: the keyboard lost its place`)
      assert.equal(await page.locator('.react-flow__node').count(), drawnBefore, `${at}: comparing changed the open diagram`)
    } finally {
      await context.close()
    }
  }
}
