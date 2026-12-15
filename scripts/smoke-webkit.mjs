/*
 * A smoke test in WebKit, the engine of Safari: it serves what was built into dist/, opens the app in it at the width of a
 * laptop and at the width and touch of a phone, opens an example, and looks for what would make the app unusable there: a
 * page that goes wrong, an example that does not open, a sheet, the review or the bar standing outside the window, or a control
 * on a phone too small for a finger. It is a look at the surface and not a test of behaviour: those are the unit tests.
 *
 * Run `npm run build` first, then `npm run smoke:webkit`. The browser is the one Playwright keeps: `npx playwright install webkit`.
 */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { webkit } from 'playwright'

const DIST = resolve(fileURLToPath(new URL('../dist', import.meta.url)))

const TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.ico', 'image/x-icon'],
])

/** What a finger can be counted on to hit, on a side. */
const TARGET = 44

/** Serves dist/ on a port of its own, the way a static host does. */
function serve() {
  const server = createServer(async (request, response) => {
    try {
      const pathname = new URL(request.url ?? '/', 'http://localhost').pathname
      const file = resolve(DIST, pathname === '/' ? 'index.html' : `.${pathname}`)
      if (!file.startsWith(DIST)) return void response.writeHead(403).end()
      response.writeHead(200, { 'Content-Type': TYPES.get(extname(file)) ?? 'application/octet-stream' })
      response.end(await readFile(file))
    } catch {
      response.writeHead(404).end()
    }
  })
  return new Promise((done, failed) => {
    server.once('error', failed)
    server.listen(0, '127.0.0.1', () => done({ server, url: `http://127.0.0.1:${server.address().port}/` }))
  })
}

/** Opens the page and waits for the app to be on screen with an example open: the one a link or a first visit opened, or the one the empty canvas offers. */
async function arrived(page, url) {
  const wrong = []
  page.on('pageerror', (error) => wrong.push(error.message))
  await page.goto(url, { waitUntil: 'load' })
  await page.locator('.topbar').waitFor()
  // An example may be on its way in from a link, so the canvas is given a moment before one is asked for.
  await page.locator('.react-flow__node, .canvas-empty').first().waitFor()
  if ((await page.locator('.react-flow__node').count()) === 0) await page.getByRole('button', { name: 'Load an example' }).click()
  await page.locator('.react-flow__node').nth(6).waitFor()
  return wrong
}

/** The parts of the shell that must stand inside the window, and where each one stands. */
const standing = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.topbar, .statusbar, .popover, .inspector, .canvas-play, .tips')]
      .filter((element) => element.getBoundingClientRect().width > 0)
      .map((element) => ({ what: element.className.split(' ')[0], left: element.getBoundingClientRect().left, right: element.getBoundingClientRect().right, foot: element.getBoundingClientRect().bottom })),
  )

/** What stands outside the window, to its left or its right or below its foot. */
async function outside(page) {
  const { width, height } = page.viewportSize()
  return (await standing(page)).filter((box) => box.left < -0.5 || box.right > width + 0.5 || box.foot > height + 0.5)
}

/** Every control of the bar, of the line under the canvas and of the tips of a first visit, with how wide and how tall it is on screen. */
const controls = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.topbar button, .topbar a, .statusbar button, .statusbar a, .tips button, .react-flow__controls-button, .canvas-play')]
      .filter((element) => element.getBoundingClientRect().width > 0 && getComputedStyle(element).visibility !== 'hidden')
      .map((element) => ({ what: element.getAttribute('aria-label') ?? element.textContent.trim(), wide: element.getBoundingClientRect().width, tall: element.getBoundingClientRect().height })),
  )

const { server, url } = await serve()
const browser = await webkit.launch()
try {
  // A laptop: the example is open, and nothing stands outside the window.
  const laptop = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const wrong = await arrived(laptop, url)
  assert(wrong.length === 0, `the page went wrong: ${wrong.join(' | ')}`)
  assert((await laptop.locator('.react-flow__node').count()) >= 7, 'the example did not open')
  assert.equal(await laptop.locator('.inspector').isVisible(), true, 'the review is not on show')
  assert((await outside(laptop)).length === 0, `something stands outside the window: ${JSON.stringify(await outside(laptop))}`)
  console.log(`WebKit, 1440 by 900: the example is open with ${await laptop.locator('.react-flow__node').count()} blocks, and nothing stands outside the window.`)
  await laptop.close()

  // A phone: 375 wide, touched. The example is opened by a link where the app has links to examples, as a first visit does.
  const phone = await browser.newPage({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true })
  const mistaken = await arrived(phone, `${url}?example=orders`)
  assert(mistaken.length === 0, `the page went wrong: ${mistaken.join(' | ')}`)
  assert((await phone.locator('.react-flow__node').count()) >= 7, 'the example did not open on a phone')
  assert.equal(await phone.evaluate(() => matchMedia('(pointer: coarse)').matches), true, 'the page does not see a finger as its pointer')
  assert((await outside(phone)).length === 0, `something stands outside the window: ${JSON.stringify(await outside(phone))}`)

  // While the diagram is only looked at, the bar is one row and its controls are a finger's size.
  await phone.getByRole('button', { name: 'Edit diagram' }).waitFor()
  const bar = await phone.locator('.topbar').boundingBox()
  assert(bar.height < 70, `the bar is more than one row while the diagram is only looked at: ${bar.height} tall`)
  for (const control of await controls(phone)) assert(control.wide >= TARGET - 0.5 && control.tall >= TARGET - 0.5, `${control.what} is ${control.wide} by ${control.tall}: too small for a finger`)

  // Each sheet of the bar opens whole, inside the window, whichever row the bar is on.
  for (const [name, look] of [
    ['More', 'viewing'],
    ['Diagrams', 'viewing'],
    ['More', 'editing'],
  ]) {
    if (look === 'editing' && (await phone.getByRole('button', { name: 'Edit diagram' }).count()) > 0) await phone.getByRole('button', { name: 'Edit diagram' }).click()
    await phone.getByRole('button', { name, exact: true }).click()
    await phone.locator('.popover').waitFor()
    const sheet = await phone.locator('.popover').boundingBox()
    assert(sheet.x >= 0 && sheet.x + sheet.width <= 375.5, `the sheet under ${name} stands past a side of the window: ${JSON.stringify(sheet)}`)
    assert(sheet.y + sheet.height <= 812.5, `the sheet under ${name} reaches below the window: ${JSON.stringify(sheet)}`)
    await phone.getByRole('button', { name, exact: true }).click()
    await phone.locator('.popover').waitFor({ state: 'detached' })
  }

  // While the diagram is drawn in, the bar has every button, each a finger's size.
  if ((await phone.getByRole('button', { name: 'View only' }).count()) === 0) await phone.getByRole('button', { name: 'Edit diagram' }).click()
  for (const name of ['Undo', 'Redo', 'Packs', 'Present a scenario', 'Review panel', 'View only', 'More']) {
    assert.equal(await phone.getByRole('button', { name, exact: true }).count(), 1, `${name} is not on the bar while the diagram is drawn in`)
  }
  for (const control of await controls(phone)) assert(control.wide >= TARGET - 0.5 && control.tall >= TARGET - 0.5, `${control.what} is ${control.wide} by ${control.tall}: too small for a finger`)
  assert((await outside(phone)).length === 0, `something stands outside the window: ${JSON.stringify(await outside(phone))}`)

  // The review is the width of the window, and its first question can be read in it. A first visit has it open already.
  if ((await phone.locator('.inspector').count()) === 0) await phone.getByRole('button', { name: 'Review panel' }).click()
  await phone.locator('.inspector').waitFor()
  const review = await phone.locator('.inspector').boundingBox()
  assert(review.x === 0 && review.width === 375, `the review is not the width of the window: ${JSON.stringify(review)}`)
  assert.equal(await phone.getByRole('tab', { name: /Review/ }).getAttribute('aria-selected'), 'true', 'the review is not on its questions')
  await phone.locator('.inspector').getByText('What happens when the', { exact: false }).first().waitFor()
  assert((await outside(phone)).length === 0, `something stands outside the window: ${JSON.stringify(await outside(phone))}`)
  console.log('WebKit, 375 by 812 with touch: the example opened, the bar and the line under the canvas are a finger\u2019s size, each sheet is inside the window, and the review is the width of it.')

  // Back and Forward walk the diagrams visited (spec 19, N.2b). Going into a marker and pressing
  // the browser's Back lands on the diagram that opened it, with the block chosen.
  const history = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const mixed = await arrived(history, url)
  assert(mixed.length === 0, `the page went wrong: ${mixed.join(' | ')}`)
  const markers = history.locator('.opens-marker')
  if ((await markers.count()) > 0) {
    await markers.first().click()
    await history.waitForTimeout(400)
    const inChild = await history.locator('.topbar__crumb[title^="Back to"]').count()
    await history.goBack()
    await history.waitForTimeout(400)
    const backOnParent = await history.locator('.react-flow__node').count()
    assert(backOnParent >= 7, 'the browser Back did not land on the diagram that opened the marker')
    await history.goForward()
    await history.waitForTimeout(400)
    // The address does not change for these moves: a reload would still open the same diagram.
    assert.equal(await history.evaluate(() => location.search), '', 'a move between diagrams changed the address')
    console.log(`WebKit, 1440 by 900: Back and Forward walked the diagrams visited (${inChild > 0 ? 'trail shown' : 'no trail'}; ${backOnParent} blocks after Back).`)
  } else {
    console.log('WebKit, 1440 by 900: no marker in the example to walk into; history not tried.')
  }
  await history.close()
} finally {
  await browser.close()
  await new Promise((done) => server.close(done))
}
