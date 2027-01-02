import { libraryExample } from './smoke-landing.mjs'
import assert from 'node:assert/strict'
import { checkImportExistingSystem } from './smoke-import-existing.mjs'

/** The example opens as the system overview on a phone-sized screen (#932); the walk resumes the drawing from there. */
async function resumeIfLanded(page) {
  await page.locator('.ovpage, .ovpage-loading, .react-flow__node').first().waitFor()
  // The landing says itself a frame after the blocks are measured: let it settle before asking what is on show.
  await page.waitForTimeout(500)
  if ((await page.locator('.ovpage, .ovpage-loading').count()) > 0) {
    await page.getByRole('button', { name: /Resume diagram/ }).click()
    await page.locator('.ovpage').waitFor({ state: 'detached' })
    await page.locator('#topbar-overview:focus').waitFor()
  }
  await page.locator('.react-flow__node').nth(6).waitFor()
}

async function checkDraftHeader(page, width, height) {
  const at = `${width}×${height}`
  const actions = await page.locator('.topbar__actions').boundingBox()
  const controls = [
    page.getByRole('button', { name: /Library/ }),
    ...(width >= 600 ? [page.locator('.topbar__trail .system-switcher__trigger')] : []),
    page.locator('#draft-system-name'),
  ]
  let left = 0
  for (const control of controls) {
    await control.tap({ trial: true })
    const box = await control.boundingBox()
    assert(box.width >= 44 && box.height >= 44, `${control} is ${box.width}×${box.height} at ${at}, expected at least 44×44`)
    assert(box.x >= left && box.x + box.width <= actions.x, `${control} overlaps another control at ${at}`)
    left = box.x + box.width
  }
}

/** Start with fresh storage so an example link cannot bypass the empty canvas. */
export async function checkEmptyCanvas(browser, url) {
  for (const [width, height, review] of [[320, 480], [360, 640], [375, 812], [667, 320], [844, 390, true], [667, 320, true], [568, 320, true], [600, 320, true], [640, 360, true], [667, 375, true], [768, 1024], [1440, 900]]) {
    const touch = width < 900
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: touch, reducedMotion: 'reduce' })
    page.setDefaultTimeout(5000)
    const button = name => page.getByRole('button', { name, exact: true })
    try {
      await page.goto(url)
      await page.locator('#empty-add-block').waitFor()
      const start = page.locator('.canvas-empty')
      const actions = ['Add a block', 'Import existing system', 'Open an example']
      assert.equal(await start.getByText(/walkthrough|sample diagrams/i).count(), 0)
      assert.equal(await start.getByRole('button').count(), actions.length)
      assert.equal(await page.locator('.react-flow__controls').count(), 0)
      const check = start.getByRole('link', { name: /Check a deployment/ })
      assert.equal(await check.getAttribute('href'), '?check=1')
      assert.equal(await check.getAttribute('target'), null, 'the check opens in the same tab')
      assert.equal(await start.locator('.canvas-empty__hint').count(), 1, 'the check entry says what it reads')
      const controls = actions.map(name => [name, start.getByRole('button', { name, exact: true })])
      for (const [name, control] of [...controls, ['Check a deployment', check]]) {
        const visible = await control.evaluate(element => {
          const box = element.getBoundingClientRect()
          return element.scrollHeight <= element.clientHeight && [box.top + 1, box.bottom - 1].every(y => element.contains(document.elementFromPoint(box.x + box.width / 2, y)))
        })
        assert(visible, `${name} is offscreen or covered at ${width}×${height}`)
      }
      if (width >= 600 && height <= 390) {
        await checkDraftHeader(page, width, height)
        if (width === 600) {
          // Reproduce wider Linux button labels even on machines with narrower fonts.
          const wider = await page.addStyleTag({ content: '.topbar button { letter-spacing: 1px }' })
          await checkDraftHeader(page, width, height)
          await wider.evaluate(style => style.remove())
        }
      }

      if (width === 1440) {
        const diagrams = page.locator('#diagrams-toggle')
        assert.equal(await diagrams.getAttribute('aria-expanded'), 'false')
        await diagrams.click()
        await page.locator('#map-filter').waitFor()
        await diagrams.click()
        await page.locator('#map-filter').waitFor({ state: 'hidden' })
        await page.locator('#inspector-panel').waitFor({ state: 'hidden' })
        await button('Review panel').press('Enter')
        await page.locator('#inspector-panel').waitFor()
        await button('Review panel').click()
        await page.locator('#inspector-panel').waitFor({ state: 'hidden' })
      }

      const more = page.locator('.canvas-empty summary')
      await more.press('Enter')
      assert(await more.evaluate(el => el.parentElement.open))
      for (const grouped of ['Describe your system', 'Drawing chat']) {
        assert(await start.getByRole('button', { name: grouped, exact: true }).isVisible())
      }
      if (width < 900) {
        assert(await start.getByRole('button', { name: 'Show diagrams' }).isVisible())
      }
      await more.press('Enter')

      const search = page.locator('#quick-add-name')
      if (width === 320 || !touch) {
        const viewing = page.locator('.canvas--viewing')
        const add = page.locator('#empty-add-block')
        await add.press('Enter')
        await search.press('Escape')
        await page.locator('.canvas-empty button:focus').waitFor()
        assert(await add.evaluate(el => el === document.activeElement))
        if (touch) {
          assert.equal(await viewing.count(), 1, 'Escape switched the phone to edit mode')
          await add.tap()
          await search.waitFor()
          await page.touchscreen.tap(2, height - 2)
          await button('Add a block').waitFor()
          assert.equal(await viewing.count(), 1, 'outside tap switched the phone to edit mode')
        }
      }

      if (review) {
        await (await libraryExample(page, undefined, control => control.tap())).tap()
        await resumeIfLanded(page)
        assert.equal(await page.locator('#inspector-panel').isVisible(), false, 'landscape review covers the example')
        await page.waitForFunction(() => {
          const canvas = document.querySelector('.canvas').getBoundingClientRect()
          const controls = ['.canvas-play', '.react-flow__controls'].map(selector => document.querySelector(selector).getBoundingClientRect())
          return [...document.querySelectorAll('.react-flow__node')].every(node => {
            const b = node.getBoundingClientRect()
            return b.width > 20 && b.left >= canvas.left && b.top >= canvas.top && b.right <= canvas.right && b.bottom <= canvas.bottom &&
              controls.every(c => b.bottom <= c.top || b.top >= c.bottom || b.left >= c.right || b.right <= c.left)
          })
        })
        await button('See 9 questions').tap()
        await page.locator('.finding__main').first().tap()
        await page.locator('#inspector-panel').waitFor({ state: 'hidden' })
        await button('See 9 questions').waitFor()
        continue
      }

      if (width === 375) {
        await (await libraryExample(page, undefined, control => control.tap())).tap()
        await resumeIfLanded(page)
        // The diagram is shown first, with its marks, and one labelled press leads to the questions they count.
        assert.equal(await page.locator('#inspector-panel').isVisible(), false, 'the review covers the diagram it is about')
        const see = button('See 9 questions')
        // A keyboard user rotating a phone should be able to continue from the same control.
        await see.focus()
        await page.setViewportSize({ width: 844, height: 390 })
        await page.waitForFunction(() => window.innerWidth === 844)
        assert(await see.evaluate(el => el === document.activeElement), 'rotation lost focus on the question count')
        await page.setViewportSize({ width: 568, height: 320 })
        await see.waitFor()
        assert(await see.evaluate(el => el === document.activeElement), 'rotation back lost focus on the review button')
        const sameRow = await see.evaluate(el => {
          const legend = document.getElementById('legend-trigger').getBoundingClientRect()
          const box = el.getBoundingClientRect()
          return box.top < legend.bottom && box.bottom > legend.top
        })
        assert(sameRow, 'the review button took an extra row in a short window')
        await page.setViewportSize({ width, height })
        await page.waitForFunction(w => window.innerWidth === w, width)
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
        const place = await see.boundingBox()
        assert(place && place.height >= 44 && place.x >= 0 && place.x + place.width <= width && place.y + place.height <= height, `the way to the questions is not on show: ${JSON.stringify(place)}`)
        const canvasHeight = () => page.locator('.canvas').evaluate(element => element.clientHeight)
        const before = await canvasHeight()
        await see.tap()
        await page.locator('.finding').first().waitFor()
        assert.equal(await page.locator('.finding[data-question]').count(), 9, 'the button counts other questions than the review shows')
        assert.equal(await page.locator('.canvas-empty').count(), 0)
        const question = page.locator('.finding').filter({ hasText: 'Notification service' }).filter({ hasText: 'downstream hangs' })
        const target = question.locator('.finding__target')
        assert.match(await target.innerText(), /Email provider/)
        assert(await target.evaluate(el => el.scrollWidth <= el.clientWidth), 'the connection name is clipped')
        // A press on the card puts the review away on a phone, where it covers the canvas, so the connection it is about is on show.
        await question.locator('.finding__main').tap()
        await page.locator('#inspector-panel').waitFor({ state: 'hidden' })
        const connection = page.locator('.react-flow__edge.selected')
        // Straight horizontal SVG edges have height 0 when labels and advisory badges hide at low zoom.
        await connection.waitFor({ state: 'attached' })
        await see.waitFor()
        assert.equal(await canvasHeight(), before, 'selecting something changed the height of the canvas')
        const shown = await connection.boundingBox()
        assert(shown && shown.x >= -0.5 && shown.y >= -0.5 && shown.x + shown.width <= width + 0.5 && shown.y + shown.height <= height + 0.5, `the connection is not on show: ${JSON.stringify(shown)}`)
        // The bar brings the review back, on the same card and with the connection still picked, so its way to the properties is there.
        await button('Review panel').tap()
        await question.locator('.finding__open').waitFor()
        await question.locator('.finding__open').tap()
        await page.getByLabel('Timeout (ms)', { exact: true }).waitFor()
        assert.equal(await page.locator('.toast.is-success').count(), 0, 'opening message remains over the form')
        continue
      }

      const add = page.locator('#empty-add-block')
      if (touch) await add.tap()
      else await add.press('Enter')
      await search.fill('Checkout')
      if (touch) await page.locator('.quick-add__controls .button--primary').tap()
      else await search.press('Enter')
      await page.locator('.react-flow__node').filter({ hasText: 'Checkout' }).waitFor()
      await page.locator('.react-flow__node').waitFor()
      await page.locator('.react-flow__controls').waitFor()
      assert.equal(await page.locator('.canvas--viewing').count(), 0)
      assert.equal(await page.locator('.canvas-empty').count(), 0)

      // Adding the first block takes the phone out of view mode and reveals the draft name.
      if (width === 320) await checkDraftHeader(page, width, height)

      if (width === 320 || width === 1440) {
        // A name alone gives no type-specific checks. Review leads back to this block without changing it.
        const activate = control => touch ? control.tap() : control.press('Enter')
        const reviewButton = page.locator('#review-trigger')
        await activate(reviewButton)
        const panel = page.locator('#inspector-panel')
        await activate(panel.getByRole('button', { name: 'Set type', exact: true }))
        const picker = page.locator('#block-type:focus')
        assert.equal(await picker.inputValue(), 'unclassified')
        await picker.selectOption('database')
        if (!touch) {
          // Move to Review as soon as Apply replaces the picker, before the next paint.
          // A deferred focus return used to steal Enter and reopen Change type instead.
          await picker.evaluate(element => {
            const observer = new MutationObserver(() => {
              if (element.isConnected) return
              observer.disconnect()
              document.getElementById('review-trigger').focus()
            })
            observer.observe(document.getElementById('inspector-panel'), { childList: true, subtree: true })
          })
        }
        await activate(button('Apply type'))
        if (touch) await reviewButton.tap()
        else {
          await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
          assert(await reviewButton.evaluate(button => document.activeElement === button), 'Applying a type stole focus from Review')
          await page.keyboard.press('Enter')
        }
        await panel.locator('.finding').filter({ hasText: 'Checkout' }).first().waitFor()
        assert.equal(await page.locator('.react-flow__node').count(), 1)
      }
    } finally {
      await page.close()
    }
  }
  await checkRequestedExample(browser, url, 'walkthrough')
  await checkRequestedExample(browser, url, 'challenge')
  await checkSketch(browser, url)
  await checkFirstExample(browser, url)
  await checkChosenPackKept(browser, url)
  await checkSharedSystemKept(browser, url)
  await checkImportExistingSystem(browser, url)
}

/** A first sketch can be named and connected before any decision about types. */
async function checkSketch(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(7000)
  const name = page.locator('#quick-add-name')
  const nodes = page.locator('.react-flow__node')
  const button = label => page.getByRole('button', { name: label, exact: true })
  try {
    await page.goto(url)
    const title = page.locator('#draft-system-name')
    await title.fill('Discard this title')
    await title.press('Escape')
    assert.equal(await title.inputValue(), '')
    await title.fill('Checkout')
    await title.press('Enter')
    await page.keyboard.type('Orders')
    assert.equal(await name.inputValue(), 'Orders')
    await name.press('Enter')
    await nodes.first().waitFor()
    await page.locator('.react-flow__pane').dblclick({ position: { x: 100, y: 160 } })
    await name.fill('Orders DB')
    await button('Use Database').press('Enter')
    await page.locator('#quick-add-name:focus').waitFor()
    assert.equal(await name.inputValue(), 'Orders DB')
    assert.equal(await nodes.count(), 1)
    await name.press('Escape')
    assert.equal(await nodes.count(), 1)
    await nodes.first().click()
    await page.keyboard.type('Redis')
    assert.equal(await page.locator('#quick-add-suggestion').count(), 0)
    await name.press('Enter')
    await nodes.nth(1).waitFor()
    await page.locator('.link__hit').first().waitFor({ state: 'attached' })
    await button('Undo').click()
    await nodes.nth(1).waitFor({ state: 'detached' })
    assert.equal(await page.locator('.link__hit').count(), 0)
    await button('Redo').click()
    const redis = nodes.filter({ hasText: 'Redis' })
    await redis.click()
    const id = await redis.getAttribute('data-id')
    const picker = page.locator('#block-type')
    const choices = page.getByRole('group', { name: 'Possible types' })
    await choices.waitFor()
    assert.deepEqual(await choices.getByRole('button').allTextContents(), ['Cache', 'Database'])
    await choices.getByRole('button', { name: 'Cache' }).press('Enter')
    assert.equal(await picker.inputValue(), 'cache')
    await button('Cancel').press('Enter')
    await page.locator('#block-type:focus').waitFor()
    assert.equal(await picker.inputValue(), 'unclassified')
    await choices.getByRole('button', { name: 'Database' }).press('Enter')
    await button('Apply type').press('Enter')
    await button('Change type').and(page.locator(':focus')).waitFor()
    await page.waitForFunction(id => {
      const saved = JSON.parse(localStorage.getItem('sruja'))
      const diagram = saved.diagrams.find(item => item.name === 'Checkout')
      return diagram && saved.systems[diagram.systemId].name === 'Checkout'
        && diagram.model.nodes.some(node => node.id === id && node.type === 'database' && node.name === 'Redis')
        && diagram.model.edges.some(edge => edge.to === id)
    }, id)
    await page.reload()
    await redis.waitFor()
    assert.equal(await redis.getAttribute('data-id'), id)
    assert.equal(await nodes.count(), 2)
    await page.locator('.link__hit').first().waitFor({ state: 'attached' })
  } finally {
    await page.close()
  }
}

/** A blank system with a share link stays beside an example after a reload, under the id Stop sharing finds the link by. */
async function checkSharedSystemKept(browser, url) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' })
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  const kept = () => page.evaluate(() => JSON.parse(localStorage.getItem('sruja')).diagrams.map(diagram => diagram.id))
  try {
    await page.goto(url)
    await page.waitForFunction(() => localStorage.getItem('sruja') !== null)
    const [shared] = await kept()
    await page.evaluate(id => {
      const share = { id: 'abcdefghij123456', key: 'k'.repeat(43), word: 'w'.repeat(43), expiresAt: '2099-01-01T00:00:00.000Z', of: 'a-b' }
      localStorage.setItem('sruja:shares', JSON.stringify({ [id]: share }))
    }, shared)
    await page.reload()
    await (await libraryExample(page)).click()
    await page.locator('.react-flow__node').first().waitFor()
    await page.waitForTimeout(600)
    assert.ok((await kept()).includes(shared), 'the shared system was replaced by the example')
    await page.reload()
    await page.locator('.react-flow__node').first().waitFor()
    assert.ok((await kept()).includes(shared), 'the shared system is gone after a reload')
    assert.ok(await page.evaluate(id => id in JSON.parse(localStorage.getItem('sruja:shares')), shared), 'the share record is gone')
  } finally {
    await context.close()
  }
}

/** A blank system a pack was switched on for is somebody's: an example opens beside it, and both are there after a reload. */
async function checkChosenPackKept(browser, url) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' })
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  // Each kept system, with the packs its root diagram lists besides core.
  const kept = () =>
    page.evaluate(() => {
      const { systems, diagrams } = JSON.parse(localStorage.getItem('sruja'))
      const packsOf = system => diagrams.find(diagram => diagram.id === system.rootDiagramId).model.packs.map(pack => pack.id).filter(id => id !== 'core')
      return Object.fromEntries(Object.values(systems).map(system => [system.name, packsOf(system)]))
    })
  const both = { 'Untitled system': ['gcp-data-lake'], 'Orders on AWS': ['aws'] }
  try {
    await page.goto(url)
    await page.getByRole('button', { name: 'Review panel', exact: true }).click()
    await page.getByRole('tab', { name: 'Diagram settings' }).click()
    const packs = page.getByRole('region', { name: 'Packs' })
    if (!(await packs.isVisible())) await page.locator('summary').filter({ hasText: 'Packs' }).click()
    await packs.getByRole('switch', { name: 'GCP data lake' }).click()
    await page.waitForFunction(() => localStorage.getItem('sruja')?.includes('gcp-data-lake'))
    await packs.getByRole('button', { name: 'Open the sample: Orders on AWS' }).click()
    await page.locator('.react-flow__node').first().waitFor()
    await page.waitForTimeout(600)
    assert.deepEqual(await kept(), both, 'the system with the chosen pack is kept beside the example')
    await page.reload()
    await page.locator('.react-flow__node').first().waitFor()
    assert.deepEqual(await kept(), both, 'the system with the chosen pack is kept after a reload')
  } finally {
    await context.close()
  }
}

/** On a first visit an example takes the place of the blank system, whichever way it is opened. */
async function checkFirstExample(browser, url) {
  for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
    for (const [way, name] of [['Orders example', 'Orders system example'], ['GCP data lake', 'GCP data lake'], ['link', 'Orders system example']]) {
      const context = await browser.newContext({ viewport, hasTouch: viewport.width < 900, reducedMotion: 'reduce' })
      const page = await context.newPage()
      page.setDefaultTimeout(10000)
      // The example opens as the system overview on a phone-sized screen (#932), and again after a reload that kept no
      // view of its own; the walk resumes the drawing from there, at whichever step it is asked for.
      const drawn = async () => {
        await page.locator('.ovpage, .ovpage-loading, .react-flow__node').first().waitFor()
        await page.waitForTimeout(500)
        if ((await page.locator('.ovpage, .ovpage-loading').count()) > 0) {
          await page.getByRole('button', { name: /Resume diagram/ }).click()
          await page.locator('.ovpage').waitFor({ state: 'detached' })
          await page.locator('#topbar-overview:focus').waitFor()
        }
        await page.locator('.react-flow__node').first().waitFor()
      }
      const systems = () => page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('sruja')).systems).map(system => system.name))
      const at = `${way} at ${viewport.width}×${viewport.height}`
      try {
        await page.goto(way === 'link' ? `${url}?example=orders` : url)
        if (way !== 'link') {
          const button = await libraryExample(page, name)
          // The view is settled as soon as the example is drawn: a tap that comes at once must not find it still sliding there.
          await page.locator('.react-flow__viewport').waitFor({ state: 'attached' })
          // On a phone the example opens as the system overview first (#932), so the drawing's own first fit is the one
          // that follows the switch back: the recorder goes in while the page stands, before the drawing is asked for.
          if (viewport.width === 390) {
            await button.click()
            await page.locator('.ovpage').waitFor()
          } else {
            await page.evaluate(() => {
              const view = document.querySelector('.react-flow__viewport')
              const initial = view.style.transform
              const fits = (window.exampleFits = [])
              const heights = (window.canvasHeights = [])

              const record = () => {
                if (document.querySelector('.react-flow__node')) {
                  const canvas = document.querySelector('.canvas')
                  if (heights.at(-1) !== canvas.clientHeight) heights.push(canvas.clientHeight)
                  const transform = document.querySelector('.react-flow__viewport').style.transform
                  if ((fits.length || transform !== initial) && fits.at(-1) !== transform) fits.push(transform)
                }
                requestAnimationFrame(record)
              }
              record()
            })
            await button.click()
          }
          if (viewport.width === 390) {
            await page.evaluate(() => {
              const fits = (window.exampleFits = [])
              const heights = (window.canvasHeights = [])

              const record = () => {
                if ([...document.querySelectorAll('.react-flow__node')].some(node => getComputedStyle(node).visibility === 'visible')) {
                  const canvas = document.querySelector('.canvas')
                  if (heights.at(-1) !== canvas.clientHeight) heights.push(canvas.clientHeight)
                  const transform = document.querySelector('.react-flow__viewport').style.transform
                  if (fits.at(-1) !== transform) fits.push(transform)
                }
                requestAnimationFrame(record)
              }
              record()
            })
            await page.getByRole('button', { name: /Resume diagram/ }).tap()
          }
          await drawn()
          await page.waitForFunction(() => window.exampleFits.length > 0)
          await page.waitForTimeout(600)
          const { fits, heights } = await page.evaluate(() => ({ fits: window.exampleFits, heights: window.canvasHeights }))
          assert.equal(fits.length, 1, `${at}: the view moved after its first fit: ${fits.join(', ')}`)
          assert.equal(heights.length, 1, `${at}: the canvas changed height after the example was drawn: ${heights.join(', ')}`)
          if (viewport.width === 1280 && way === 'Orders example') {
            let count = 1
            for (const size of [{ width: 800, height: 1280 }, viewport]) {
              await page.setViewportSize(size)
              await page.waitForFunction(before => window.canvasHeights.length > before, count)
              await page.waitForTimeout(600)
              const resized = await page.evaluate(() => window.canvasHeights)
              count += 1
              assert.equal(resized.length, count, `${at}: rotating to ${size.width} gave canvas heights ${resized.join(', ')}`)
              if (size === viewport) assert.equal(resized.at(-1), heights[0], `${at}: rotating back did not restore the canvas height`)
            }
          }
          if (viewport.width < 600) {
            // A phone opens on the whole diagram. A wider window keeps the names readable, so a large one can reach past it.
            const offScreen = await page.evaluate(() => {
              const canvas = document.querySelector('.react-flow').getBoundingClientRect()
              const boxes = [...document.querySelectorAll('.react-flow__node')].map(block => block.getBoundingClientRect())
              return boxes.filter(box => box.left < canvas.left - 1 || box.top < canvas.top - 1 || box.right > canvas.right + 1 || box.bottom > canvas.bottom + 1).length
            })
            assert.equal(offScreen, 0, `${at}: ${offScreen} blocks are off screen as the example opens`)
          }
        }
        await drawn()
        await page.waitForTimeout(600)
        assert.deepEqual(await systems(), [name], `${at}: only the example is kept`)
        await page.reload()
        await drawn()
        assert.deepEqual(await systems(), [name], `${at}: only the example is kept after a reload`)
      } finally {
        await context.close()
      }
    }
  }
}


/** Explicit learning activities should open directly, even on an overview-sized phone. */
async function checkRequestedExample(browser, url, activity) {
  const page = await browser.newPage({ viewport: { width: 375, height: 812 }, hasTouch: true })
  page.setDefaultTimeout(5000)
  try {
    await page.goto(url)
    await page.getByRole('button', { name: /^Library/ }).tap()
    const library = page.getByRole('dialog', { name: 'Library' })
    const summary = library.locator('.library__examples > summary')
    await summary.waitFor()
    assert.equal(await library.getByRole('button', { name: 'Take the walkthrough' }).count(), 0)
    await summary.tap()
    if (activity === 'challenge') {
      await library.getByText('Challenges', { exact: true }).tap()
      await library.locator('.library__examples details button').first().tap()
      await page.locator('.challenge__goals').waitFor()
    } else {
      await library.getByRole('button', { name: 'Take the walkthrough' }).tap()
      await page.locator('.walkthrough__step').waitFor()
    }
    await page.locator('.react-flow__node').first().waitFor()
    assert.equal(await page.locator('.ovpage').count(), 0)
  } finally {
    await page.close()
  }
}
