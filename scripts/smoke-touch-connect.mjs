import assert from 'node:assert/strict'
import { CHILD_ID, perfSaved } from './perf-seed.mjs'

const GROUP = 'g1'

/** Waits until the canvas has not moved for half a second. The header gets taller for editing, and the drawing is then fitted again. */
async function canvasStopped(page) {
  await page.evaluate(() => {
    window.smokeCanvas = { at: '', since: 0 }
  })
  await page.waitForFunction(() => {
    const at = document.querySelector('.react-flow__viewport').style.transform
    if (at !== window.smokeCanvas.at) window.smokeCanvas = { at, since: performance.now() }
    return performance.now() - window.smokeCanvas.since > 500
  })
}

/** A phone page with three blocks and a group that opens a diagram, ready to be drawn in. */
async function openPhone(browser, url) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' })
  const page = await context.newPage()
  page.setDefaultTimeout(5000)
  const saved = perfSaved()
  const [parent, inside] = saved.diagrams
  inside.parent.blockId = GROUP
  parent.viewport = { x: 0, y: 40, zoom: 0.6 }
  const { nodes } = parent.model
  parent.model.nodes = [...nodes.slice(1, 4), { ...nodes[1], id: GROUP, type: 'group', name: 'Inner parts', props: {}, opens: CHILD_ID }]
  parent.model.edges = []
  parent.model.layout = {
    p1: { x: 40, y: 40, w: 210, h: 80 },
    p2: { x: 400, y: 40, w: 210, h: 80 },
    p3: { x: 400, y: 250, w: 210, h: 80 },
    [GROUP]: { x: 40, y: 420, w: 240, h: 160 },
  }
  await page.addInitScript((data) => {
    localStorage.setItem('sruja', JSON.stringify(data))
    localStorage.setItem('sruja:tips', 'put away')
  }, saved)
  await page.goto(url)
  await page.locator('.react-flow__node[data-id="p1"]').waitFor()
  await page.getByRole('button', { name: 'More', exact: true }).tap()
  await page.getByRole('button', { name: 'Edit diagram' }).tap()
  await page.locator('.canvas--viewing').waitFor({ state: 'detached' })
  await canvasStopped(page)
  return page
}

/**
 * Sends a touch: `points` are the fingers down after it. Chromium takes it as input, so it also pans and pinches. The
 * other engines give a script no such way in, so there the event is made on the element each finger first landed on, which
 * is where a browser sends it even once that element has left the page.
 */
async function touchSender(browser, page) {
  if (browser.browserType().name() === 'chromium') {
    const session = await page.context().newCDPSession(page)
    return (type, points) => session.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) })
  }
  return (type, points) =>
    page.evaluate(([type, points]) => {
      const held = (window.smokeTouches ??= [])
      const down = points.map(([x, y], identifier) => {
        const target = held[identifier]?.target ?? document.elementFromPoint(x, y)
        return { identifier, target, clientX: x, clientY: y }
      })
      const changed = type === 'touchEnd' || type === 'touchCancel' ? held.slice(down.length) : type === 'touchStart' ? down.slice(held.length) : down
      window.smokeTouches = down
      const event = new Event(type.toLowerCase(), { bubbles: true, cancelable: type !== 'touchCancel' })
      // WebKit lets no script construct a Touch or a TouchEvent.
      changed[0].target.dispatchEvent(Object.assign(event, { touches: down, targetTouches: down, changedTouches: changed }))
    }, [type, points])
}

/** Connecting blocks and groups by touch: the first drag joins them, and a touch that ends another way leaves nothing behind. */
export async function checkTouchConnect(browser, url) {
  const page = await openPhone(browser, url)
  const touch = await touchSender(browser, page)
  const node = (id) => page.locator(`.react-flow__node[data-id="${id}"]`)
  const quickAdd = page.locator('.quick-add')
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('sruja')).diagrams[0].model.edges.map(({ from, to }) => `${from}>${to}`).join(' '))
  const centre = async (id) => {
    const { x, y, width, height } = await node(id).boundingBox()
    return [x + width / 2, y + height / 2]
  }
  const dotOf = async (id) => {
    const { x, y, width, height } = await node(id).locator('.block__connect--right').boundingBox()
    return [x + width / 2, y + height / 2]
  }
  const move = async ([fromX, fromY], [toX, toY]) => {
    for (let step = 1; step <= 8; step += 1) {
      await touch('touchMove', [[fromX + ((toX - fromX) * step) / 8, fromY + ((toY - fromY) * step) / 8]])
      await page.evaluate(() => new Promise(requestAnimationFrame))
    }
  }
  const drag = async (from, to) => {
    await touch('touchStart', [from])
    await move(from, to)
    await touch('touchEnd', [])
  }
  const settled = async (edges, what) => {
    await page.waitForTimeout(700)
    assert.equal(await saved(), edges, what)
    assert.equal(await page.locator('.react-flow__connection').count(), 0, `${what}: a line was left behind`)
    assert.equal(await node('p1').locator('.block__connect--right').evaluate((dot) => getComputedStyle(dot).opacity), '1', `${what}: the dot did not come back`)
  }

  try {
    await drag(await dotOf('p1'), await centre('p2'))
    await settled('p1>p2', 'the first drag joins two blocks')
    await page.getByRole('button', { name: 'Undo' }).tap()
    await settled('', 'one undo takes the connection away')
    await page.getByRole('button', { name: 'Redo' }).tap()
    await settled('p1>p2', 'redo puts it back')

    await drag(await dotOf('p1'), await centre('p1'))
    await settled('p1>p2', 'a drag that ends on its own block joins nothing')
    await drag(await dotOf('p1'), await centre('p2'))
    await settled('p1>p2', 'joining the same two blocks again adds nothing')
    // It picks out the connection that is there, whose own ends would then take the next touch.
    await page.keyboard.press('Escape')
    await page.locator('.link__halo').waitFor({ state: 'detached' })
    const [lineX, lineY] = await centre('p1')
    const [endX] = await centre('p2')
    await drag(await dotOf('p3'), [(lineX + endX) / 2, lineY])
    await quickAdd.waitFor()
    await page.keyboard.press('Escape')
    await settled('p1>p2', 'a drag that ends on a connection asks for a block, as on empty canvas')

    await drag(await dotOf('p1'), [200, 520])
    await quickAdd.waitFor()
    await page.keyboard.press('Escape')
    await settled('p1>p2', 'a drag that ends on nothing asks for a block')

    const dot = await dotOf('p1')
    const otherDot = await dotOf('p2')
    const p3 = await centre('p3')
    await touch('touchStart', [dot])
    await move(dot, p3)
    await touch('touchCancel', [])
    await settled('p1>p2', 'a cancelled touch joins nothing')
    await touch('touchStart', [p3])
    await touch('touchEnd', [])
    await settled('p1>p2', 'the touch after a cancelled one joins nothing')
    // That touch was a tap on a block, which opens its properties over the canvas. Only Chromium turns the sent touches into a click.
    if (browser.browserType().name() === 'chromium') {
      await page.locator('#inspector-panel').waitFor()
      await page.getByRole('button', { name: 'Review panel', exact: true }).tap()
      await page.locator('#inspector-panel').waitFor({ state: 'hidden' })
      // The four ports must stay reachable without taking taps meant for the block.
      const hits = await node('p3').evaluate(block => {
        const { x, y, width, height } = block.getBoundingClientRect()
        const portAt = (left, top) => document.elementFromPoint(left, top)?.closest('.block__connect')?.dataset.handlepos
        return {
          ports: [...block.querySelectorAll('.block__connect')].map(dot => {
            const box = dot.getBoundingClientRect()
            return portAt(box.x + box.width / 2, box.y + box.height / 2)
          }).sort(),
          body: [0.25, 0.5, 0.75].some(part => portAt(x + width / 2, y + height * part)),
        }
      })
      assert.deepEqual(hits, { ports: ['bottom', 'left', 'right', 'top'], body: false })
    }

    await touch('touchStart', [dot])
    await move(dot, p3)
    await touch('touchStart', [p3, otherDot])
    await touch('touchMove', [p3, [300, 600]])
    await touch('touchEnd', [p3])
    await touch('touchEnd', [])
    await settled('p1>p2', 'a second finger drops the connection')
    assert.equal(await quickAdd.count(), 0, 'a dropped connection asked for a block')

    await drag(await dotOf(GROUP), await centre('p3'))
    await settled(`p1>p2 ${GROUP}>p3`, 'a drag joins a group to a block')
    await drag(await dotOf('p1'), await centre(GROUP))
    await settled(`p1>p2 ${GROUP}>p3 p1>${GROUP}`, 'a drag joins a block to a group')

    await page.touchscreen.tap(...(await dotOf('p1')))
    await quickAdd.waitFor()
    await page.keyboard.press('Escape')

    if (browser.browserType().name() === 'chromium') await checkPanAndPinch(page, touch, drag, centre)
  } finally {
    await page.context().close()
  }
}

/** One finger on empty canvas still moves the view, and two still zoom it. */
async function checkPanAndPinch(page, touch, drag, centre) {
  // On a phone the fitted diagram can fall below the focus threshold, putting Show all over the drag.
  const focus = page.locator('.canvas-block-focus')
  if (await focus.isVisible()) {
    await focus.getByRole('button', { name: 'Show all', exact: true }).tap()
    await focus.waitFor({ state: 'detached' })
  }
  assert(await page.evaluate(() => document.elementFromPoint(200, 640)?.matches('.react-flow__pane')), 'the pan must start on empty canvas')
  const [before] = await centre('p1')
  await drag([200, 640], [240, 640])
  await page.waitForTimeout(300)
  assert((await centre('p1'))[0] > before + 20, 'one finger did not move the view')

  const width = async () => (await page.locator('.react-flow__node[data-id="p1"]').boundingBox()).width
  const drawn = await width()
  await touch('touchStart', [[180, 640], [220, 640]])
  for (let apart = 10; apart <= 60; apart += 10) await touch('touchMove', [[180 - apart, 640], [220 + apart, 640]])
  await touch('touchEnd', [])
  await page.waitForTimeout(300)
  assert((await width()) > drawn * 1.3, 'two fingers did not zoom the view')
}
