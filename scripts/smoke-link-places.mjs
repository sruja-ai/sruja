import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { resumeIfLanded } from './smoke-landing.mjs'
import { checkLinkImpact } from './smoke-link-impact.mjs'

const ADDRESS = 'https://tracker.example.com/item/42'
const LABEL = 'PAY-42'

const act = (page, phone, control) => (phone ? control.tap() : control.press('Enter'))

/** Selects a block and opens its properties. */
async function openProperties(page, phone, id) {
  const node = page.locator(`.react-flow__node[data-id="${id}"]`)
  if (!phone) await node.focus()
  await act(page, phone, node)
  const properties = page.getByRole('tab', { name: 'Properties' })
  await properties.waitFor()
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

const LONG_ADDRESS = 'https://tracker.example.com/a/long/path/without/a/label/item/42?view=all&filter=everything#comment-7'

/** Verifies short hover/focus labels on long unlabeled addresses (#560) and scroll cues on long place lists (#561). */
async function checkScrollCueAndTooltips(browser, url, kept) {
  const crowded = structuredClone(kept)
  const open = crowded.diagrams.find((diagram) => diagram.id === crowded.open)
  const [first] = open.model.nodes
  for (const holder of [...open.model.nodes, ...open.model.edges]) {
    holder.externalLinks = [{ url: ADDRESS, label: LABEL }]
  }
  first.externalLinks = [{ url: ADDRESS, label: LABEL }, { url: LONG_ADDRESS }]

  // #560 at 1440 x 900: short tooltips fit inside the panel on hover and focus; accessible names stay distinct.
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  await desktop.addInitScript((value) => {
    if (!localStorage.getItem('sruja')) localStorage.setItem('sruja', value)
  }, JSON.stringify(crowded))
  const desktopPage = await desktop.newPage()
  desktopPage.setDefaultTimeout(10000)
  try {
    await desktopPage.goto(url)
    await desktopPage.locator('.react-flow__node').first().waitFor()
    await openProperties(desktopPage, false, first.id)
    const copyBtn = desktopPage.getByRole('button', { name: `Copy address of ${LONG_ADDRESS}`, exact: true })
    const removeBtn = desktopPage.getByRole('button', { name: `Remove link ${LONG_ADDRESS}`, exact: true })
    await copyBtn.waitFor()
    assert.equal(await copyBtn.getAttribute('data-tip'), 'Copy address')
    assert.equal(await removeBtn.getAttribute('data-tip'), 'Remove link')

    for (const [name, control] of [['copy', copyBtn], ['remove', removeBtn]]) {
      await control.hover()
      const hoverFit = await control.evaluate((el) => {
        const panel = el.closest('.inspector').getBoundingClientRect()
        const tip = getComputedStyle(el, '::after')
        return { width: parseFloat(tip.width), content: tip.content, panelWidth: panel.width, opacity: tip.opacity }
      })
      assert(hoverFit.width > 0 && hoverFit.width < hoverFit.panelWidth, `${name} hover tooltip width ${hoverFit.width} should fit inside ${hoverFit.panelWidth}`)
      await control.focus()
      const focusTip = await control.evaluate((el) => getComputedStyle(el, '::after').content)
      assert(focusTip.includes(name === 'copy' ? 'Copy address' : 'Remove link'), `${name} focus tooltip content was ${focusTip}`)
    }
  } finally {
    await desktop.close()
  }

  // #561 at 390 x 844 with touch: 12 other places show that more follow without scrolling; scrolling clears bottom cue;
  // renaming the selected block so the last listed connection wraps restores the bottom cue without scrolling or resizing.
  const lastEdge = open.model.edges.at(-1)
  const wrappedBlock = open.model.nodes.find((node) => node.id === lastEdge?.from) ?? first
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' })
  await phone.addInitScript((value) => {
    if (!localStorage.getItem('sruja')) localStorage.setItem('sruja', value)
  }, JSON.stringify(crowded))
  const phonePage = await phone.newPage()
  phonePage.setDefaultTimeout(10000)
  try {
    await phonePage.goto(url)
    await phonePage.locator('.react-flow__node').first().waitFor()
    await openProperties(phonePage, true, wrappedBlock.id)
    const places = phonePage.getByRole('list', { name: `Also linked from for ${LABEL}` })
    await places.waitFor()
    const classesAtTop = await places.evaluate((ul) => {
      const wrap = ul.closest('.external-links__places-scroll')
      return { above: wrap.classList.contains('is-more-above'), below: wrap.classList.contains('is-more-below'), overflows: ul.scrollHeight > ul.clientHeight }
    })
    assert(classesAtTop.overflows, '390px list with 12 other places should overflow')
    assert.equal(classesAtTop.above, false, '390px list at top should not show top cue')
    assert.equal(classesAtTop.below, true, '390px list at top should show bottom scroll cue')

    await places.evaluate((ul) => {
      ul.scrollTop = ul.scrollHeight
      ul.dispatchEvent(new Event('scroll'))
    })
    await phonePage.waitForFunction(() => {
      const ul = document.querySelector('.external-links__places-scroll ul')
      const wrap = ul?.closest('.external-links__places-scroll')
      return wrap?.classList.contains('is-more-above') && !wrap.classList.contains('is-more-below')
    })

    // Rename the selected block so the last listed connection wraps to multiple lines (same row count and box height).
    const beforeHeight = await places.evaluate((ul) => ul.scrollHeight)
    const nameField = phonePage.getByLabel('Name', { exact: true })
    await nameField.fill('Primary Gateway Service Handling Worldwide Customer Orders And Billing Requests')
    await nameField.press('Enter')
    await phonePage.waitForFunction((prev) => {
      const ul = document.querySelector('.external-links__places-scroll ul')
      return ul && ul.scrollHeight > prev
    }, beforeHeight)
    // Wait two frames with no scroll or resize, then assert the bottom cue returned automatically.
    await phonePage.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
    const afterRename = await places.evaluate((ul) => {
      const wrap = ul.closest('.external-links__places-scroll')
      return {
        above: wrap.classList.contains('is-more-above'),
        below: wrap.classList.contains('is-more-below'),
        hasMoreBelow: ul.scrollTop + ul.clientHeight < ul.scrollHeight - 1,
      }
    })
    assert.equal(afterRename.hasMoreBelow, true, 'wrapping the last connection should create hidden content below')
    assert.equal(afterRename.below, true, 'bottom scroll cue should return after rename without scrolling or resizing')
    assert.equal(afterRename.above, true, 'top scroll cue should stay visible after rename')

    const lastBtn = places.getByRole('button').last()
    await lastBtn.scrollIntoViewIfNeeded()
    assert(await lastBtn.isVisible(), 'last place in scrollable list should be reachable')
  } finally {
    await phone.close()
  }
}

/** A link is added to a scenario, undone and redone on a desktop, and kept through a reload, then followed to a block with the same link and back, by keyboard on a desktop and by touch on a phone. */
async function checkFlowLink(browser, url, { kept, one }) {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const at = `${width}px, scenario`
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
      await openProperties(page, phone, one.id)
      await act(page, phone, page.getByRole('tab', { name: 'Flows' }))
      const [scenario] = (await keptOfOpen(page)).model.flows
      const savedLinks = (count) => page.waitForFunction((wanted) => {
        const all = JSON.parse(localStorage.getItem('sruja'))
        return (all.diagrams.find((diagram) => diagram.id === all.open).model.flows[0].externalLinks ?? []).length === wanted
      }, count)

      await act(page, phone, page.getByRole('button', { name: 'Add a link' }))
      await page.waitForFunction(() => document.activeElement?.getAttribute('type') === 'url')
      await page.keyboard.type(ADDRESS)
      await page.getByLabel('Label (optional)').fill(LABEL)
      await page.getByLabel('Label (optional)').press('Enter')
      await page.waitForFunction(() => document.activeElement?.textContent?.includes('Add a link'))
      await savedLinks(1)
      // On a phone the panel covers the undo buttons.
      if (!phone) {
        await act(page, phone, page.getByRole('button', { name: /^Undo/ }).first())
        await savedLinks(0)
        await act(page, phone, page.getByRole('button', { name: /^Redo/ }).first())
        await savedLinks(1)
      }
      await page.reload()

      const places = page.getByRole('list', { name: `Also linked from for ${LABEL}` })
      const goTo = async (name, tab) => {
        await act(page, phone, places.getByRole('button', { name, exact: true }))
        await page.waitForFunction((address) => document.activeElement?.dataset.link === address, ADDRESS)
        assert.equal(await page.getByRole('tab', { name: tab }).getAttribute('aria-selected'), 'true', `${at}: ${name} did not open in ${tab}`)
      }
      await page.locator('.react-flow__node').first().waitFor()
      // The panel stays open through a reload on a phone.
      const flowsTab = page.getByRole('tab', { name: 'Flows' })
      if (!(await flowsTab.isVisible())) await act(page, phone, page.getByRole('button', { name: /review panel/i }).first())
      await act(page, phone, flowsTab)
      await goTo(one.name, 'Properties')
      assert(await page.locator(`.react-flow__node[data-id="${one.id}"]`).evaluate((drawn) => drawn.classList.contains('selected')), `${at}: ${one.name} is not selected`)
      await goTo(`Scenario: ${scenario.name}`, 'Flows')
      assert.equal(await page.locator('.flows__pick.is-active .flows__pick-name').innerText(), scenario.name, `${at}: the scenario is not the one open`)
      const overflow = await page.locator('#inspector-panel').evaluate((panel) => panel.scrollWidth - panel.clientWidth)
      assert(overflow <= 0, `${at}: the panel scrolls sideways by ${overflow}px`)
      await goTo('The diagram itself', 'Diagram settings')
    } finally {
      await context.close()
    }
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
      // The seeded save may hold no view of its own, so a phone opens the overview first (#932); the walk resumes the drawing.
      await resumeIfLanded(page)
      const drawing = async () => (await keptOfOpen(page)).model
      const before = await drawing()
      const node = (id) => page.locator(`.react-flow__node[data-id="${id}"]`)
      const places = page.getByRole('list', { name: `Also linked from for ${LABEL}` })
      const listed = () => places.getByRole('button').allInnerTexts()
      const onTheLink = () => page.waitForFunction((address) => document.activeElement?.dataset.link === address, ADDRESS)

      await openProperties(page, phone, one.id)
      await places.waitFor()
      assert.deepEqual(await listed(), ['The diagram itself', other.name, connection], `${at}: the places listed for ${one.name}`)
      const shortCue = await places.evaluate((ul) => {
        const wrap = ul.closest('.external-links__places-scroll')
        return { above: wrap.classList.contains('is-more-above'), below: wrap.classList.contains('is-more-below') }
      })
      assert.deepEqual(shortCue, { above: false, below: false }, `${at}: short list that fits should show no scroll cue`)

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
      const choose = async () => {
        await act(page, phone, page.getByRole('button', { name: 'More', exact: true }))
        await act(page, phone, page.getByRole('button', { name: 'Choose links for a copy…' }))
      }
      await choose()
      const check = page.getByRole('checkbox', { name: new RegExp('Block · ' + one.name) })
      if (phone) await check.tap()
      else await check.press('Space')
      const downloading = page.waitForEvent('download')
      await act(page, phone, page.getByRole('button', { name: 'Download copy (1 selected)' }))
      const file = JSON.parse(await readFile(await (await downloading).path(), 'utf8'))
      const copied = file.diagrams?.[0].model ?? file
      assert.deepEqual(copied.nodes.find(node => node.id === one.id).externalLinks, [{ url: ADDRESS, label: LABEL }])
      assert.equal(JSON.stringify(file).split(ADDRESS).length, 2, 'only the chosen attachment travels')
      await choose()
      assert.equal(await check.isChecked(), false, 'a later file must start empty')
      assert.deepEqual(await drawing(), before, 'preparing a copy changed the drawing')
    } finally {
      await context.close()
    }
    await checkOutOfSight(browser, url, { kept, one, other, far, connection, width, height })
  }
  await checkFlowLink(browser, url, { kept, one })
  await checkScrollCueAndTooltips(browser, url, kept)
  await checkLinkImpact(browser, url)
}
