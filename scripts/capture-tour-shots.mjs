/*
 * The four screenshots of the checkout tour on sruja.ai, in site/images/: the Review and the Playback of the
 * checkout-incident example, each at a desk's size and at a phone's. Run `npm run build` first, then
 * `node scripts/capture-tour-shots.mjs`. Playwright takes each one as a PNG, and libwebp's cwebp turns it into a
 * lossless WebP, so its small words stay exact: that is already well under half the PNG's weight.
 *
 * What each keeps. The Review is the whole app down to the status bar, which is cut off as it says nothing about
 * the question, with the retries question opened on "Why this question". The Playback is the second step of
 * "Lost payment response", Orders asking Payments for the money, as the talk frames it, with the caption bar whole
 * under it. The desk's window is the width of its pictures; the Review's is made taller until the opened question
 * clears the status bar, and the picture is cut where the bar starts. The phone's is 480 wide, where the name of
 * the scenario fits its list whole, at twice the density of its picture; the Playback is cut from above the top row
 * of blocks, and the Review is the one card. Each picture is checked for what is cut before it is written.
 */
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { chromium } from 'playwright'

const DIST = resolve(fileURLToPath(new URL('../dist', import.meta.url)))
const IMAGES = resolve(fileURLToPath(new URL('../site/images', import.meta.url)))
const EXAMPLE = 'checkout-incident'
const SCENARIO = 'Lost payment response'
const STEP = 2
const DESK = { width: 1575, height: 940 }
const PHONE = { width: 480, height: 932 }
const PHONE_DENSITY = 2
/** Room round the card in the phone's Review, within what is drawn next to it. */
const AIR = 12
/** Room above the top row of blocks in the phone's Playback. */
const HEAD_ROOM = 48

const TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.ico', 'image/x-icon'],
  ['.woff2', 'font/woff2'],
])

/** Serves dist/ on a port of its own, the way a static host does. */
function serve() {
  const server = createServer(async (request, response) => {
    try {
      const pathname = new URL(request.url ?? '/', 'http://localhost').pathname
      const file = resolve(DIST, pathname === '/' ? 'index.html' : `.${pathname}`)
      if (!file.startsWith(DIST)) return void response.writeHead(403).end()
      const body = await readFile(file)
      response.writeHead(200, { 'Content-Type': TYPES.get(extname(file)) ?? 'application/octet-stream' })
      response.end(body)
    } catch {
      response.writeHead(404).end()
    }
  })
  return new Promise((done, broken) => {
    server.once('error', broken)
    server.listen(0, '127.0.0.1', () => done({ server, url: `http://127.0.0.1:${server.address().port}/` }))
  })
}

/** Waits for the view to stop moving and for the blocks' entrance to finish, as the smoke tests do. */
async function settled(page) {
  const read = () => page.evaluate(() => document.querySelector('.react-flow__viewport')?.style.transform ?? '')
  let last = null
  for (let at = 0; at < 12; at++) {
    const now = await read()
    if (now === last) break
    last = now
    await page.waitForTimeout(250)
  }
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(700)
}

const boxOf = (locator) => locator.evaluate((element) => {
  const { left, top, right, bottom, width, height } = element.getBoundingClientRect()
  return { left, top, right, bottom, width, height }
})

/** The blocks drawn, in pixels of the page. */
const nodeBoxes = (page) => page.evaluate(() => [...document.querySelectorAll('.react-flow__node')].map((node) => {
  const { left, top, right, bottom } = node.getBoundingClientRect()
  return { left, top, right, bottom }
}))

/** Throws when a block is cut by the edge of the picture — one wholly outside it is not cut, as the outer columns of a diagram are on a phone — or stands under the caption bar. */
function checkWhole(boxes, within, under = []) {
  for (const box of boxes) {
    const inside = box.right > within.left && box.left < within.right && box.bottom > within.top && box.top < within.bottom
    const whole = box.left >= within.left && box.top >= within.top && box.right <= within.right && box.bottom <= within.bottom
    if (inside && !whole) throw new Error(`A block is cut by the edge of the picture: ${JSON.stringify(box)} over ${JSON.stringify(within)}`)
    for (const bar of under) {
      if (inside && box.left < bar.right && box.right > bar.left && box.top < bar.bottom && box.bottom > bar.top) {
        throw new Error(`A block stands under the caption bar: ${JSON.stringify(box)} under ${JSON.stringify(bar)}`)
      }
    }
  }
}

/** Opens the example, with the tips of a first visit put away under the app's own key (src/io/tips.ts). */
async function open(page, url, search = '') {
  await page.addInitScript(() => localStorage.setItem('sruja:tips', 'put away'))
  await page.goto(`${url}?example=${EXAMPLE}${search}`, { waitUntil: 'load' })
}

/** Brings the talk to the step the picture shows, and leaves the pointer off its controls. */
async function playStep(page) {
  await page.locator('#present-scenario').waitFor()
  await page.locator('#present-scenario').selectOption({ label: SCENARIO })
  await settled(page)
  await page.getByRole('button', { name: `Step ${STEP}`, exact: true }).click()
  await page.mouse.move(1, 1)
  await settled(page)
  const bar = await boxOf(page.locator('.present'))
  checkWhole(await nodeBoxes(page), { left: 0, top: 0, right: page.viewportSize().width, bottom: page.viewportSize().height }, [bar])
  return bar
}

/** Opens the retries question on "Why this question", and leaves the pointer off it. */
async function openWhy(page) {
  const card = page.locator('.finding').first()
  await card.waitFor()
  await card.getByRole('button', { name: 'Why this question' }).click()
  await page.mouse.move(1, 1)
  await page.waitForTimeout(500)
  return card
}

/** The PNG of a page, as a lossless WebP in site/images/. Returns its size in pixels and in bytes. */
async function keep(page, name, png, clip) {
  await page.screenshot({ path: png, ...(clip ? { clip } : {}) })
  const out = resolve(IMAGES, name)
  try {
    await promisify(execFile)('cwebp', ['-quiet', '-lossless', '-m', '6', '-z', '9', png, '-o', out])
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    throw new Error('cwebp is needed to write the WebP files. Install libwebp (brew install webp) and run again.')
  }
  const header = await readFile(png)
  return { name, width: header.readUInt32BE(16), height: header.readUInt32BE(20), bytes: (await stat(out)).size }
}

const work = await mkdtemp(join(tmpdir(), 'sruja-tour-'))
const { server, url } = await serve()
const browser = await chromium.launch()
const kept = []
try {
  // The desk's Review: the whole app, cut where the status bar starts. The window is made taller when the opened
  // question would run under the status bar, so no line of it is lost.
  {
    const page = await browser.newPage({ viewport: DESK })
    await open(page, url)
    const card = await openWhy(page)
    await settled(page)
    for (let grown = 0; grown < 2; grown++) {
      const { bottom } = await boxOf(card)
      const { top } = await boxOf(page.locator('.statusbar'))
      if (bottom + AIR <= top) break
      await page.setViewportSize({ ...DESK, height: page.viewportSize().height + Math.ceil(bottom + AIR - top) })
      await settled(page)
    }
    const status = await boxOf(page.locator('.statusbar'))
    const question = await boxOf(card)
    if (question.bottom > status.top) throw new Error(`The question runs under the status bar: ${question.bottom} over ${status.top}`)
    const canvas = await boxOf(page.locator('.react-flow'))
    checkWhole(await nodeBoxes(page), canvas)
    kept.push(await keep(page, 'checkout-review.webp', join(work, 'desk-review.png'), { x: 0, y: 0, width: DESK.width, height: Math.floor(status.top) }))
    await page.close()
  }
  // The desk's Playback.
  {
    const page = await browser.newPage({ viewport: DESK })
    await open(page, url, '&present=1')
    await playStep(page)
    kept.push(await keep(page, 'checkout-play.webp', join(work, 'desk-play.png')))
    await page.close()
  }
  // The phone's Playback: from above the top row of blocks to the foot of the window, where the bar keeps its own room.
  {
    const page = await browser.newPage({ viewport: PHONE, deviceScaleFactor: PHONE_DENSITY, isMobile: true, hasTouch: true })
    await open(page, url, '&present=1')
    await playStep(page)
    // The name of the scenario is read whole only where it fits its list: a list narrower than its name cuts it short.
    const fits = await page.locator('#present-scenario').evaluate((select) => {
      const style = getComputedStyle(select)
      const context = document.createElement('canvas').getContext('2d')
      context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
      const room = select.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
      return context.measureText(select.options[select.selectedIndex].text).width + 28 <= room
    })
    if (!fits) throw new Error(`"${SCENARIO}" does not fit the scenario list at ${PHONE.width}px; widen PHONE.`)
    const from = Math.floor(Math.min(...(await nodeBoxes(page)).map((box) => box.top)) - HEAD_ROOM)
    kept.push(await keep(page, 'checkout-mobile-play.webp', join(work, 'phone-play.png'), { x: 0, y: Math.max(0, from), width: PHONE.width, height: PHONE.height - Math.max(0, from) }))
    await page.close()
  }
  // The phone's Review: the card of the retries question, as the review opens over the drawing.
  {
    const page = await browser.newPage({ viewport: PHONE, deviceScaleFactor: PHONE_DENSITY, isMobile: true, hasTouch: true })
    await open(page, url)
    await page.getByRole('button', { name: /^Resume diagram/ }).click()
    await page.getByRole('button', { name: /^See \d+ questions$/ }).click()
    const card = await openWhy(page)
    await settled(page)
    await card.evaluate((element) => element.scrollIntoView({ block: 'start' }))
    await page.locator('.inspector__body').evaluate((body, air) => { body.scrollTop -= air }, AIR)
    await page.waitForTimeout(300)
    const question = await boxOf(card)
    const sheet = await boxOf(page.locator('.inspector__body'))
    if (question.top < sheet.top || question.bottom + AIR > sheet.bottom) throw new Error(`The card is cut by the review sheet: ${JSON.stringify(question)} in ${JSON.stringify(sheet)}`)
    // The room round the card ends where the nearest things drawn over and under it begin, so none of them is in the picture.
    const { above, below } = await card.evaluate((element) => {
      const { top, bottom } = element.getBoundingClientRect()
      let above = -Infinity
      let below = Infinity
      for (const other of document.querySelectorAll('.inspector__body *')) {
        if (other.contains(element) || element.contains(other)) continue
        const box = other.getBoundingClientRect()
        if (box.height === 0) continue
        if (box.bottom <= top + 0.5) above = Math.max(above, box.bottom)
        if (box.top >= bottom - 0.5) below = Math.min(below, box.top)
      }
      return { above, below }
    })
    const x = Math.max(0, question.left - AIR)
    const y = Math.max(question.top - AIR, Math.ceil(above))
    kept.push(await keep(page, 'checkout-mobile-review.webp', join(work, 'phone-review.png'), {
      x,
      y,
      width: Math.min(PHONE.width, question.right + AIR) - x,
      height: Math.min(PHONE.height, question.bottom + AIR, Math.floor(below)) - y,
    }))
    await page.close()
  }
} finally {
  await browser.close()
  await new Promise((finished) => server.close(finished))
  await rm(work, { recursive: true, force: true })
}
for (const { name, width, height, bytes } of kept) console.log(`${name}: ${width}x${height}, ${bytes} bytes`)
