import assert from 'node:assert/strict'
import { resumeIfLanded } from './smoke-landing.mjs'

/**
 * Waits for the talk to move to another step, so the camera's move is known to have been asked for before the
 * walk reads where it landed. Fails the wait when the step does not change.
 */
const stepChanged = (page, was) =>
  page.waitForFunction(
    (was) => {
      const text = document.querySelector('.present__count')?.textContent
      return text !== undefined && text !== was
    },
    was,
    { timeout: 5000 },
  )

/** The zoom of the view, read from what the canvas has drawn. */
const zoomOf = (page) =>
  page.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelector('.react-flow__viewport')).transform).a)

/**
 * Waits for the camera to land and returns the zoom it settled at. `from` is the zoom the walk read before the
 * step: within ten drawn frames of the step changing, the zoom must leave `from` — the camera is commanded in the
 * same commit that changed the step, and the reduced motion the walk asks for gives the command no duration, so
 * xyflow applies it with no tween (its getD3Transition: a duration of zero returns the bare selection) on its
 * next frame. A step whose camera is commanded where it already was never leaves `from`, and returns it once the
 * grace is spent. Five equal frames after the zoom has left `from` are the landing: with no tween there are no
 * mid-flight values to hold, so a hold can only stand where the camera landed. The bound is wall-clock and kept
 * outside the frame callback, so frames that stop or a camera that never settles fail bounded instead of hanging. */
export const landedZoom = (page, from, limit = 5000) =>
  page.evaluate(async (bound) => {
    const zoom = () => new DOMMatrix(getComputedStyle(document.querySelector('.react-flow__viewport')).transform).a
    const began = performance.now()
    let seen = zoom()
    let held = 0
    let grace = 10
    let moved = seen !== bound.from
    let fired = 0
    while (!(moved && held >= 5)) {
      const remaining = bound.limit - (performance.now() - began)
      if (remaining <= 0) throw new Error(`the camera had not landed within ${bound.limit}ms of the step`)
      // The wait is bounded by the clock, not by the frame: a page whose frames stop fails now, not at some
      // outer timeout.
      await Promise.race([
        new Promise((resolve) => requestAnimationFrame(() => { fired += 1; resolve() })),
        new Promise((resolve) => setTimeout(resolve, remaining)),
      ])
      if (fired === 0) throw new Error(`the frames stopped with ${Math.ceil(remaining)}ms left to read the camera`)
      const now = zoom()
      if (now !== seen) {
        seen = now
        held = 0
        moved = moved || now !== bound.from
      } else held += 1
      if (!moved && --grace === 0) return bound.from
    }
    return seen
  }, { from, limit })

/**
 * Waits for the camera to hold still and returns the view's transform as drawn. Unlike `landedZoom`, nothing has to move: a
 * step fitted again in a canvas made shorter can keep its zoom and move only its place, and a view told of a size it already
 * had moves nothing at all. The hold is eight equal drawn frames, bounded by the clock as above.
 */
export const cameraSettled = (page, limit = 5000) =>
  page.evaluate(async (limit) => {
    const read = () => getComputedStyle(document.querySelector('.react-flow__viewport')).transform
    const began = performance.now()
    let seen = read()
    let held = 0
    while (held < 8) {
      const remaining = limit - (performance.now() - began)
      if (remaining <= 0) throw new Error(`the camera had not settled within ${limit}ms`)
      await Promise.race([
        new Promise((resolve) => requestAnimationFrame(() => resolve())),
        new Promise((resolve) => setTimeout(resolve, remaining)),
      ])
      const now = read()
      if (now === seen) held += 1
      else {
        seen = now
        held = 0
      }
    }
    return seen
  }, limit)

/**
 * A talk on a laptop and on a phone: the progress marks on one row that holds them all, each drawn as a slim bar, the
 * caption card no taller than its words, and the view following a step to a size the step can be read at.
 */
export async function checkPresent(browser, url) {
  for (const [label, size, touch] of [
    ['desktop', { width: 1440, height: 900 }, false],
    ['phone', { width: 390, height: 844 }, true],
  ]) {
    // Less motion gives the camera's command no duration, so xyflow applies it with no tween and the walk can
    // read the landing from the zoom alone (landedZoom). Firefox has no mobile emulation to ask for, and is given
    // the touch alone, as the smoke suite gives it.
    const page = await browser.newPage({ viewport: size, hasTouch: touch, reducedMotion: 'reduce', ...(touch && browser.browserType().name() !== 'firefox' ? { isMobile: true } : {}) })
    page.setDefaultTimeout(5000)
    try {
      const wrong = []
      page.on('pageerror', (error) => wrong.push(error.message))
      await page.goto(`${url}?example=orders`, { waitUntil: 'load' })
      await resumeIfLanded(page)
      await page.locator('.react-flow__node').nth(6).waitFor()

      // On a phone the review covers the canvas, and the way into the talk with it.
      const review = page.getByRole('button', { name: 'Review panel' })
      if ((await review.isVisible().catch(() => false)) && (await review.getAttribute('aria-pressed')) === 'true') await review.click()
      const play = page.locator('.canvas-play')
      if (await play.isVisible().catch(() => false)) await play.click()
      else await page.locator('.canvas-play').click()
      await page.locator('.present').waitFor()
      await page.waitForFunction(() => document.activeElement?.matches('.present')).catch(() => {
        throw new Error(`On a ${label}, starting a talk did not move the focus to its bar.`)
      })

      // A short scenario name is read whole, also beside the buttons of a phone's bar.
      const name = await page.locator('#present-scenario').evaluate((list) => {
        const style = getComputedStyle(list)
        const pen = document.createElement('canvas').getContext('2d')
        pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
        const words = list.selectedOptions[0].text
        return { words, needs: pen.measureText(words).width, room: list.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) }
      })
      assert(name.needs <= name.room, `on a ${label}, the bar has ${Math.floor(name.room)}px for "${name.words}", which needs ${Math.ceil(name.needs)}px: the name is cut`)

      // Every step and the end on one row, all of them inside it, each painted as a slim mark and not as its whole target.
      const marks = await page.locator('.present__ticks').evaluate((ticks) => {
        const row = ticks.getBoundingClientRect()
        return {
          left: row.left,
          right: row.right,
          client: ticks.clientWidth,
          scroll: ticks.scrollWidth,
          marks: [...ticks.querySelectorAll('.present__tick')].map((tick) => {
            const box = tick.getBoundingClientRect()
            const paint = getComputedStyle(tick, '::before')
            return { top: Math.round(box.top), left: box.left, right: box.right, width: box.width, end: tick.classList.contains('present__tick--end'), height: parseFloat(paint.height) }
          }),
        }
      })
      assert(marks.marks.length >= 2, 'the bar holds no progress marks')
      assert.equal(new Set(marks.marks.map((mark) => mark.top)).size, 1, 'the progress marks stand on more than one row')
      assert(marks.scroll <= marks.client + 1, `the progress marks ask for ${marks.scroll}px in a ${marks.client}px row: the rest is cut away`)
      for (const mark of marks.marks) {
        assert(mark.left >= marks.left - 0.5 && mark.right <= marks.right + 0.5, 'a progress mark stands outside its row')
        assert(mark.height <= 8, `a progress mark is painted ${mark.height}px tall: the whole target, not a mark`)
      }
      // The end is as easy to press as a step: a finger's width by touch, and 24px with a mouse.
      const end = marks.marks.find((mark) => mark.end)
      assert(end && end.width >= (touch ? 43.5 : 23.5), `the end's target is ${end?.width}px wide: too small to press`)
      // The end is a mark of the row like the others, and named for what it is.
      assert.equal(await page.locator('.present__ticks .present__tick--end').count(), 1, 'the end has no mark')
      assert.match(await page.locator('.present__tick--end').getAttribute('aria-label'), /end/i)

      // The caption card is no taller than its words, all of them, and the room they are given.
      const caption = await page.locator('.present__caption').evaluate((card) => {
        const style = getComputedStyle(card)
        const parts = [...card.children].map((child) => child.getBoundingClientRect().height)
        const gap = parseFloat(style.rowGap) || 0
        return {
          card: card.getBoundingClientRect().height,
          words: parts.reduce((sum, height) => sum + height, 0) + gap * Math.max(0, parts.length - 1),
          padding: parseFloat(style.paddingTop) + parseFloat(style.paddingBottom),
        }
      })
      assert(caption.card <= caption.words + caption.padding + 8, `the caption card is ${caption.card}px for ${caption.words}px of words: empty rows under them`)

      // A step fills the view with what it lights, rather than showing the whole diagram at the desk's margin.
      const first = await page.locator('.present__count').innerText()
      const from = await zoomOf(page)
      await page.getByRole('button', { name: 'Next', exact: true }).click()
      await stepChanged(page, first)
      const stepZoom = await landedZoom(page, from)
      const second = await page.locator('.present__count').innerText()
      const lit = await page.locator('.react-flow__node.is-lit').first().boundingBox()
      assert.notEqual(second, first, 'Next did not move to the next step')
      assert(stepZoom > 0.5, `a step is shown at ${stepZoom}: the whole diagram's size, not the step's`)
      assert(lit && lit.width >= 80, `the step's block is ${lit?.width}px wide on screen: too small to read`)

      // Back from the step after it returns to this one, at the size a step is shown at. The first step is the whole
      // diagram, so the way back is walked between two steps.
      await page.getByRole('button', { name: 'Next', exact: true }).click()
      await stepChanged(page, second)
      const third = await page.locator('.present__count').innerText()
      await page.getByRole('button', { name: 'Back', exact: true }).click()
      await stepChanged(page, third)
      const backZoom = await landedZoom(page, stepZoom)
      assert.equal(await page.locator('.present__count').innerText(), second, 'Back did not return to the step before')
      // The wait's own landing tolerance is enforced here: the zoom read is returned when the
      // wait runs out, so a back step shown even a little off the step's size must fail here.
      assert(
        Math.abs(backZoom - stepZoom) < 1e-3,
        `going back is shown at ${backZoom}, not at the step's ${stepZoom}`,
      )

      // The bar stands inside the window, its marks above its own border.
      const bar = await page.locator('.present').boundingBox()
      assert(bar && bar.y >= 0 && bar.y + bar.height <= size.height + 0.5, `the bar stands past the window: ${JSON.stringify(bar)}`)

      // The keys move the talk along, and Esc puts it away again. The focus is taken off the controls first, so the keys
      // are the talk's and not a button's own. Space plays or pauses the talk; Enter goes on to the next step.
      const stepNow = () => page.locator('.present__count').innerText().then((text) => Number(text.split('/')[0]))
      const now = await stepNow()
      const playButton = page.locator('.present').getByRole('button', { name: 'Play', exact: true })
      const pauseButton = page.locator('.present').getByRole('button', { name: 'Pause', exact: true })
      await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur())
      await page.keyboard.press('Space')
      assert.equal(await pauseButton.count(), 1, 'Space did not play the talk')
      await page.keyboard.press('Space')
      assert.equal(await playButton.count(), 1, 'Space did not pause the talk again')
      const beforeEnter = await page.locator('.present__count').innerText()
      await page.keyboard.press('Enter')
      await stepChanged(page, beforeEnter)
      assert.equal(await stepNow(), now + 1, 'Enter did not move to the next step')
      await page.keyboard.press('Escape')
      // A browser that gave the talk the whole screen takes the first Esc to leave it; the next leaves the talk.
      await page.waitForTimeout(400)
      if (await page.locator('.present').isVisible().catch(() => false)) await page.keyboard.press('Escape')
      await page.locator('.present').waitFor({ state: 'detached' })

      assert(wrong.length === 0, `the page went wrong: ${wrong.join(' | ')}`)
      console.log(`${label} ${size.width} by ${size.height}: the marks fit one row as slim bars, the caption fits its words, and a step is shown at ${stepZoom}.`)
    } finally {
      await page.close()
    }
  }
}

/**
 * A saved system for the short-canvas walk (#342): a service block with a database block stacked under it, joined by one
 * connection, and a two-step scenario that lights the service and then the connection. Written into the browser's storage
 * in the shape the app saves now (version 3), as `perfSaved` does for the timed run.
 */
function twoStepSaved() {
  const savedAt = Date.now()
  const kept = new Date(savedAt).toISOString()
  const name = 'Two-step service and database'
  const model = {
    version: 1,
    nodes: [
      { id: 'svc', type: 'service', name: 'Orders API', props: { instances: 1 } },
      { id: 'db', type: 'database', name: 'Orders DB', props: { replicas: 1, backups: true } },
    ],
    edges: [{ id: 'e1', from: 'svc', to: 'db', props: { call: 'sync', timeoutMs: null, retries: 0, circuitBreaker: false, interaction: 'read-write' } }],
    layout: { svc: { x: 40, y: 40, w: 210, h: 64 }, db: { x: 40, y: 300, w: 210, h: 64 } },
    dismissed: [],
    packs: [{ id: 'core', version: '1.0.0' }],
    level: 'containers',
    flows: [{
      id: 'f1', name: 'Save an order', steps: [
        { id: 's1', type: 'process', caption: 'The customer places an order.', nodes: ['svc'] },
        { id: 's2', type: 'message', caption: 'The API saves the order in the database.', edge: 'e1' },
      ],
    }],
  }
  return {
    version: 3, open: 'sys', prefs: {},
    diagrams: [{ id: 'sys', name, model, viewport: { x: -10, y: -10, zoom: 1 }, savedAt, systemId: 'sys', parent: null }],
    systems: { sys: { id: 'sys', name, rootDiagramId: 'sys', createdAt: kept, updatedAt: kept } },
    lastOpenedSystemId: 'sys',
  }
}

/**
 * A talk on a canvas made shorter while it is on (#342): the talk starts at 1024 by 900, and the window is then made
 * 1024 by 664, as a window dragged smaller, a phone turning, or a talk leaving the whole screen does. The camera follows
 * the change, and at every step — on show, after Next, after Back, and after the following is turned off, the view zoomed
 * by hand and the following turned back on — every lit block stands whole above the bar, and its centre is the block
 * itself. The page refuses the talk's ask for the whole screen: a headless WebKit window that was given it cannot be made
 * shorter, and the talk already runs in the window where the ask is refused.
 */
export async function checkPresentClear(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1024, height: 900 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(5000)
  try {
    const wrong = []
    page.on('pageerror', (error) => wrong.push(error.message))
    await page.addInitScript(([key, tipsKey, saved]) => {
      localStorage.setItem(key, saved)
      localStorage.setItem(tipsKey, 'put away')
      Element.prototype.requestFullscreen = function () { return Promise.reject(new Error('the walk keeps the window as it is')) }
    }, ['sruja', 'sruja:tips', JSON.stringify(twoStepSaved())])
    await page.goto(url, { waitUntil: 'load' })
    await page.locator('.react-flow__node[data-id="db"]').waitFor()
    const play = page.locator('.canvas-play')
    await play.click()
    await page.locator('.present').waitFor()

    const clear = (at) => checkLitBlocks(page, at)
    const count = () => page.locator('.present__count').innerText()
    const view = () => page.evaluate(() => getComputedStyle(document.querySelector('.react-flow__viewport')).transform)

    await page.setViewportSize({ width: 1024, height: 664 })
    await cameraSettled(page)
    await clear('on the first step, the window made shorter')
    const first = await count()
    await page.getByRole('button', { name: 'Next', exact: true }).click()
    await stepChanged(page, first)
    await cameraSettled(page)
    await clear('after Next')
    const second = await count()
    await page.getByRole('button', { name: 'Back', exact: true }).click()
    await stepChanged(page, second)
    await cameraSettled(page)
    await clear('after Back')

    // The following is turned off and the view zoomed in by hand, so a lit block leaves its place; turned back on, the
    // talk's camera comes back to the step. The focus is taken off the controls first, so F is the talk's key. The view
    // is read once it has settled after the wheel: it is drawn a frame after the wheel is taken.
    await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur())
    await page.keyboard.press('f')
    await page.mouse.move(512, 200)
    const zoomedFrom = await view()
    await page.mouse.wheel(0, -240)
    const zoomedByHand = await cameraSettled(page)
    assert(zoomedByHand !== zoomedFrom, 'the wheel did not zoom the view by hand')
    await page.keyboard.press('f')
    await cameraSettled(page)
    await clear('after the following is turned back on')

    assert(wrong.length === 0, `the page went wrong: ${wrong.join(' | ')}`)
    console.log('1024 by 664 under a talk: every lit block stands above the bar and its centre is the block, after the window was made shorter, after Next, after Back, and after the following is turned back on.')
  } finally {
    await page.close()
  }

  const engine = browser.browserType?.().name()
  if (engine === 'chromium' || engine === 'webkit') await checkCaptionChange(browser, url)
  if (engine === 'chromium') await checkLandscape(browser, url)
}

// Every lit block whole above the bar, and its centre the block itself.
async function checkLitBlocks(page, at) {
  const lit = await page.evaluate(() => {
    const bar = document.querySelector('.present').getBoundingClientRect()
    return [...document.querySelectorAll('.react-flow__node.is-lit')].map((node) => {
      const box = node.getBoundingClientRect()
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
      return { id: node.getAttribute('data-id'), centre: hit !== null && node.contains(hit), foot: box.bottom, bar: bar.top }
    })
  })
  assert(lit.length > 0, `${at}: no block is lit`)
  for (const { id, centre, foot, bar } of lit) {
    assert(centre, `${at}: the centre of ${id} is not the block: it is under the bar`)
    assert(foot <= bar, `${at}: ${id} reaches ${Math.round(foot - bar)}px under the bar`)
  }
}

// A short phone can lose the active blocks behind the playback controls even when the bar fits the window.
async function checkLandscape(browser, url) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' })
  page.setDefaultTimeout(5000)
  const button = (name) => page.getByRole('button', { name, exact: true })
  try {
    // Chromium cannot resize a fullscreen window to simulate rotation.
    await page.addInitScript(() => { Element.prototype.requestFullscreen = undefined })
    await page.goto(`${url}?example=orders`)
    await resumeIfLanded(page)
    await page.locator('.react-flow__node').nth(6).waitFor()
    const review = button('Review panel')
    if (await review.isVisible() && await review.getAttribute('aria-pressed') === 'true') await review.tap()
    await page.locator('.canvas-play').tap()
    await page.locator('.present').waitFor()
    for (const [width, height] of [[568, 260], [568, 320], [667, 375], [844, 390]]) {
      await page.setViewportSize({ width, height })
      const check = async (step) => {
        await button(`Step ${step}`).and(page.locator('[aria-current="step"]')).waitFor()
        await cameraSettled(page)
        await checkLitBlocks(page, `${width}×${height} step ${step}`)
      }
      await check(1)
      await button('Next').tap()
      await check(2)
      const missed = await page.locator('.present button, .present select').evaluateAll((controls) =>
        controls.filter((control) => {
          const box = control.getBoundingClientRect()
          const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
          return box.width < 24 || box.height < 24 || !control.contains(hit)
        }).map((control) => control.getAttribute('aria-label') || control.textContent),
      )
      assert.deepEqual(missed, [], `${width}: playback targets too small or obscured`)

      // Exercise a caption longer than the sample's without changing the saved diagram.
      const caption = page.locator('.present__caption')
      await caption.locator('.present__line').first().evaluate((line) => { line.textContent = line.textContent.repeat(12) })
      const room = await caption.evaluate((el) => {
        const style = getComputedStyle(el)
        return el.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)
          - parseFloat(getComputedStyle(el.querySelector('.present__text')).lineHeight)
      })
      assert(room >= -0.5, `${width}×${height}: less than one line of caption is visible`)
      await button('Stop presenting').focus()
      await page.keyboard.press('Tab')
      await page.locator('.present__caption:focus-visible').waitFor()
      await page.keyboard.press('ArrowDown')
      await page.waitForFunction(() => document.querySelector('.present__caption').scrollTop > 0)
      await page.keyboard.press('Tab')
      assert(await button('Back').evaluate((el) => el.matches(':focus-visible')))
      await button('Step 5').tap()
      await check(5)
      await button('Back').tap()
      await check(4)
      await page.keyboard.press('ArrowLeft')
      await check(3)
      await button('The end').tap()
      assert.equal(await button('Next').count(), 0)
      await button('Start again').tap()
      await check(1)
    }
    await button('Stop presenting').tap()
    await page.locator('.app__canvas:focus').waitFor()
  } finally {
    await page.close()
  }
}

async function checkCaptionChange(browser, url) {
  const page = await browser.newPage({ viewport: { width: 568, height: 320 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' })
  page.setDefaultTimeout(5000)
  try {
    const saved = twoStepSaved()
    const parent = saved.diagrams[0]
    parent.name = 'Payments platform for international merchant settlements'
    const child = structuredClone(parent)
    child.id = 'inside'
    child.name = 'Orders API, inside'
    child.parent = { diagramId: parent.id, blockId: 'svc' }
    saved.diagrams.push(child)
    parent.model.nodes[0].opens = child.id
    const docs = `https://docs.example.com/${'a'.repeat(160)}`
    parent.model.nodes[0].about = { docs }
    const flow = parent.model.flows[0]
    for (const step of flow.steps) step.caption = step.caption.repeat(30)
    await page.addInitScript((data) => {
      localStorage.setItem('sruja', data)
      localStorage.setItem('sruja:tips', 'put away')
      Element.prototype.requestFullscreen = undefined
    }, JSON.stringify(saved))
    await page.goto(url)
    await page.locator('.canvas-play').tap()
    const caption = page.locator('.present__caption')
    await page.locator('.opens-marker').tap()
    const home = page.getByRole('button', { name: `Back to “${parent.name}”`, exact: true })
    await home.waitFor()
    await cameraSettled(page)
    const lineFits = await caption.evaluate((el) => {
      const style = getComputedStyle(el)
      return el.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)
        >= parseFloat(getComputedStyle(el.querySelector('.present__text')).lineHeight)
    })
    assert(lineFits, 'the return button left no room for a caption line')
    assert.equal(await caption.getAttribute('tabindex'), '0', 'overflowing caption needs explicit keyboard access')
    const tab = browser.browserType().name() === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab'
    await page.getByRole('button', { name: 'Stop presenting' }).focus()
    await page.keyboard.press(tab)
    await page.locator('.present__caption:focus-visible').waitFor()
    await page.keyboard.press('ArrowDown')
    await page.waitForFunction(() => document.querySelector('.present__caption').scrollTop > 0)
    await page.keyboard.press('ArrowUp')
    assert.equal(await caption.evaluate((el) => el.scrollTop), 0)
    await page.keyboard.press(tab)
    assert(await home.evaluate((el) => el.matches(':focus-visible')))
    await page.keyboard.press('Enter')
    await page.locator('.opens-marker').waitFor()
    assert.equal(await page.locator('.present__tick[aria-current="step"]').getAttribute('aria-label'), 'Step 1')
    await page.locator('.opens-marker').tap()
    await home.tap()
    await page.locator('.opens-marker').waitFor()
    const region = await caption.elementHandle()
    const context = caption.locator('.present__context')
    assert((await context.innerText()).includes(docs))
    const firstOverflow = await caption.evaluate((el) => {
      el.scrollTop = el.scrollHeight
      el.scrollLeft = el.scrollWidth
      return el.scrollWidth - el.clientWidth
    })
    assert(await caption.evaluate((el) => el.scrollTop > 0))
    await page.getByRole('button', { name: 'Next', exact: true }).tap()
    await caption.getByText(/The API saves/).waitFor()
    await cameraSettled(page)
    assert(await region.evaluate((el) => el.isConnected && el.scrollTop === 0), 'the next caption must start at the top of the same live region')
    assert((await context.innerText()).includes(docs))
    assert.equal(await caption.evaluate((el) => el.scrollLeft), 0, 'Next retained a sideways offset from the long URL')
    assert.equal(firstOverflow, 0, 'the first step must wrap the full URL')
    assert.equal(await caption.evaluate((el) => el.scrollWidth - el.clientWidth), 0, 'the next step must wrap the full URL')
  } finally {
    await page.close()
  }
}

/**
 * Waits for the talk to move to another step by itself. A step can stay for as long as the longest hold, so the bound is
 * longer than stepChanged's.
 */
const autoStepChanged = (page, was) =>
  page.waitForFunction(
    (was) => {
      const text = document.querySelector('.present__count')?.textContent
      return text !== undefined && text !== was
    },
    was,
    { timeout: 8000 },
  )

/** The longest a step stays, and a moment more: nothing may move in this time while the talk is paused. */
const LONGEST_HOLD = 6500

/**
 * Play and Pause on a laptop and on a phone, with less motion so a step's time is its hold alone: the transcript holds
 * every caption and marks the step on show, Play moves the caption and the count on, Pause holds, Space resumes and
 * pauses, a step taken by hand pauses, a hidden tab pauses and the talk stays paused when the tab is shown again, the
 * talk stops at the end, and nothing moves after Esc.
 */
export async function checkAutoPlay(browser, url) {
  for (const [label, size, touch] of [
    ['desktop', { width: 1440, height: 900 }, false],
    ['phone', { width: 375, height: 812 }, true],
  ]) {
    const page = await browser.newPage({ viewport: size, hasTouch: touch, reducedMotion: 'reduce', ...(touch && browser.browserType().name() !== 'firefox' ? { isMobile: true } : {}) })
    page.setDefaultTimeout(5000)
    try {
      const wrong = []
      page.on('pageerror', (error) => wrong.push(error.message))
      await page.goto(`${url}?example=orders`, { waitUntil: 'load' })
      await resumeIfLanded(page)
      await page.locator('.react-flow__node').nth(6).waitFor()
      const review = page.getByRole('button', { name: 'Review panel' })
      if ((await review.isVisible().catch(() => false)) && (await review.getAttribute('aria-pressed')) === 'true') await review.click()
      await page.locator('.canvas-play').click()
      const bar = page.locator('.present')
      await bar.waitFor()
      const step = () => bar.locator('.present__count').innerText()
      const stepNumber = async () => Number((await step()).split('/')[0])
      const caption = () => bar.locator('.present__text').innerText()
      const button = (name) => bar.getByRole('button', { name, exact: true })
      const playing = () => button('Pause').count().then((count) => count === 1)
      const lines = bar.locator('.present__transcript li')
      // A second row of buttons makes the bar tall enough to cover the blocks of the step.
      const assertOneButtonRow = async (state) => {
        const tops = await bar.locator('.present__row').last().locator('.present__transport button').evaluateAll((buttons) => buttons.map((own) => Math.round(own.getBoundingClientRect().top)))
        assert.equal(new Set(tops).size, 1, `${label}: the buttons of the bar wrap while ${state}`)
      }
      const marked = () => lines.evaluateAll((items) => items.findIndex((item) => item.getAttribute('aria-current') === 'step'))

      // The transcript holds one line for each step, and marks the step on show.
      const ticks = await bar.locator('.present__tick').count()
      assert.equal(await lines.count(), ticks - 1, 'the transcript does not hold one line for each step')
      assert.equal(await marked(), (await stepNumber()) - 1, 'the transcript does not mark the step on show')

      // Play moves the caption and the count on, and the transcript's mark with them.
      const shown = await caption()
      const first = await step()
      await button('Play').click()
      assert(await playing(), 'Play did not offer Pause')
      await assertOneButtonRow('playing')
      await autoStepChanged(page, first)
      assert.notEqual(await caption(), shown, 'Play did not change the caption')
      assert.equal(await marked(), (await stepNumber()) - 1, "the transcript's mark did not move with the talk")

      // Pause holds the talk for longer than any step would stay.
      await button('Pause').click()
      const held = await step()
      // The second step of Orders connects the load balancer to the API. Switching
      // views must keep that exchange paused at the same point in the story.
      const blocks = page.locator('.react-flow__node:visible')
      const links = page.locator('.react-flow__edge')
      assert.equal(await blocks.count(), 2, 'unrelated blocks remain in the focused step')
      await links.first().waitFor({ state: 'attached' })
      assert.equal(await links.count(), 1, 'unrelated connections remain in the focused step')
      assert.equal(await page.locator('.react-flow__background:visible, .block__summary:visible').count(), 0)
      await button('Show the whole architecture').click()
      await blocks.nth(6).waitFor()
      await button('Show the whole architecture').click()
      await blocks.nth(2).waitFor({ state: 'hidden' })
      assert.equal(await blocks.count(), 2)
      assert.equal(await step(), held)
      await page.waitForTimeout(LONGEST_HOLD)
      assert.equal(await step(), held, 'the talk went on while paused')

      // Space resumes the talk, and Space again pauses it. The focus is taken off the controls first, so the key is the talk's.
      await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur())
      await page.keyboard.press('Space')
      assert(await playing(), 'Space did not resume the talk')
      await autoStepChanged(page, held)
      await page.keyboard.press('Space')
      assert(!(await playing()), 'Space did not pause the talk')
      const heldAgain = await step()
      await page.waitForTimeout(LONGEST_HOLD)
      assert.equal(await step(), heldAgain, 'the talk went on after Space paused it')

      // A step taken by hand pauses the talk.
      await page.keyboard.press('Space')
      assert(await playing(), 'Space did not resume the talk before a step taken by hand')
      await page.keyboard.press('ArrowRight')
      assert(!(await playing()), 'a step taken by hand did not pause the talk')

      // A hidden tab pauses the talk, and the talk stays paused once the tab is shown again.
      await button('Play').click()
      assert(await playing(), 'Play did not resume the talk before the tab was hidden')
      const visibility = (state) =>
        page.evaluate((state) => {
          Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
          document.dispatchEvent(new Event('visibilitychange'))
        }, state)
      await visibility('hidden')
      assert(!(await playing()), 'a hidden tab did not pause the talk')
      await visibility('visible')
      const afterHidden = await step()
      await page.waitForTimeout(LONGEST_HOLD)
      assert.equal(await step(), afterHidden, 'the talk went on by itself when the tab was shown again')

      // From the last step, Play reaches the end and stops there.
      await bar.getByRole('button', { name: `Step ${ticks - 1}`, exact: true }).click()
      await button('Play').click()
      await bar.locator('.present__tick--end[aria-current="step"]').waitFor({ timeout: 8000 })
      assert(!(await playing()), 'the talk did not stop at the end')

      // Esc puts the talk away, and nothing moves it afterwards.
      await page.keyboard.press('Escape')
      await page.waitForTimeout(400)
      if (await bar.isVisible().catch(() => false)) await page.keyboard.press('Escape')
      await bar.waitFor({ state: 'detached' })
      const litAfter = await page.locator('.react-flow__node.is-lit').count()
      await page.waitForTimeout(LONGEST_HOLD)
      assert.equal(await bar.count(), 0, 'the talk came back after Esc')
      assert.equal(await page.locator('.react-flow__node.is-lit').count(), litAfter, 'a step moved the diagram after the talk ended')
      assert(wrong.length === 0, `the page went wrong: ${wrong.join(' | ')}`)
      console.log(`${label} ${size.width} by ${size.height}: the transcript holds every caption, Play moves the talk on, Pause, a step taken by hand and a hidden tab hold it, and it stops at the end.`)
    } finally {
      await page.close()
    }
  }
}
