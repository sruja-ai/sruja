import { libraryExample } from './smoke-landing.mjs'
/*
 * The two canvas screenshots the brand keeps: docs/images/review-tab.png, the whole app at a
 * laptop's size with the Orders system example open, and docs/brand/og-canvas.png, the crop of it
 * that renderOgImage() in scripts/icons.ts composes into the social preview card. Run `npm run
 * build` first, then `node scripts/capture-brand-shots.mjs`. The canvas zoom controls are hidden
 * for the shot, so no control is cut in half by the crop's edge.
 */
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const DIST = resolve(fileURLToPath(new URL('../dist', import.meta.url)))
const REVIEW_TAB = resolve(fileURLToPath(new URL('../docs/images/review-tab.png', import.meta.url)))
const OG_CANVAS = resolve(fileURLToPath(new URL('../docs/brand/og-canvas.png', import.meta.url)))

/** The window of og-canvas.png inside review-tab.png: the canvas and the review, with the app's
 * own bars left out — under the top bar, over the status bar, the diagram and the whole review
 * panel inside, and the cut below the review's second question, in the gap before the third. */
const CANVAS_CROP = { x: 240, y: 60, width: 1200, height: 653 }

const TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.ico', 'image/x-icon'],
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

const { server, url } = await serve()
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  // The tips of a first visit would stand over the canvas; they are put away under the app's own
  // key (src/io/tips.ts), the way the smoke test does it.
  await page.addInitScript(([tipsKey]) => localStorage.setItem(tipsKey, 'put away'), ['sruja:tips'])
  await page.goto(url, { waitUntil: 'load' })
  await page.locator('.topbar').waitFor()
  // The example may be a click away on an empty first canvas.
  await page.locator('.react-flow__node, .canvas-empty').first().waitFor()
  if ((await page.locator('.react-flow__node').count()) === 0) await (await libraryExample(page)).click()
  await page.locator('.react-flow__node').nth(6).waitFor()
  await page.locator('.inspector').waitFor()
  // The view settles when the transform reads the same twice, a quarter second apart (as in smoke-fit).
  const settled = async () => {
    const read = () => page.evaluate(() => document.querySelector('.react-flow__viewport').style.transform)
    let last = null
    for (let at = 0; at < 8; at++) {
      const now = await read()
      if (now === last) return
      last = now
      await page.waitForTimeout(250)
    }
  }
  // The example opens fitted; the crop's window is narrower than the fitted canvas, so the diagram
  // is wheeled out a notch at a time — over the canvas near the review's side, so the shrink pulls
  // it towards the panel and away from the window's left edge — until it sits inside the window.
  const inWindow = () =>
    page.evaluate(() => {
      const boxes = [...document.querySelectorAll('.react-flow__node')].map((node) => node.getBoundingClientRect())
      const left = Math.min(...boxes.map((box) => box.left))
      const right = Math.max(...boxes.map((box) => box.right))
      return left >= 262 && right <= 1118
    })
  await page.locator('.react-flow__controls-fitview').click()
  await settled()
  await page.mouse.move(1100, 450)
  for (let notch = 0; notch < 5 && !(await inWindow()); notch++) {
    await page.mouse.wheel(0, 120)
    await settled()
  }
  if (!(await inWindow())) throw new Error('the diagram did not come inside the crop window after five notches')
  // The zoom controls are a tool of the person drawing, not part of the picture the card shows.
  await page.addStyleTag({ content: '.react-flow__controls { display: none !important }' })
  await settled()
  // The blocks arrive with an entrance of their own, and the panels with the app's fonts.
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(600)
  await page.screenshot({ path: REVIEW_TAB })
  await page.screenshot({ path: OG_CANVAS, clip: CANVAS_CROP })
  console.log(`Wrote ${REVIEW_TAB} and ${OG_CANVAS}.`)
} finally {
  await browser.close()
  await new Promise((finished) => server.close(finished))
}
