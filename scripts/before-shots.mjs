// Captures the "before" surfaces from the build of main in /tmp/sruja-main: the same three
// views the phase 3 shots took, so the PR can show what changed.
import { chromium } from 'playwright'
import { mkdir } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readFile } from 'node:fs/promises'

const DIST = resolve(fileURLToPath(new URL('/tmp/sruja-main/dist', import.meta.url)))
const SHOT_DIR = resolve(fileURLToPath(new URL('../docs/superpowers/screenshots/phase3', import.meta.url)))
const TYPES = new Map([['.html','text/html; charset=utf-8'],['.js','text/javascript; charset=utf-8'],['.css','text/css; charset=utf-8'],['.svg','image/svg+xml'],['.png','image/png'],['.ico','image/x-icon'],['.json','application/json'],['.woff2','font/woff2']])
const server = createServer((req, res) => {
  const path = req.url === '/' ? '/index.html' : req.url.split('?')[0]
  const file = join(DIST, path.replace(/^\//, '') || 'index.html')
  res.setHeader('Content-Type', TYPES.get(extname(file)) ?? 'application/octet-stream')
  readFile(file).then((b) => res.end(b)).catch(() => { res.statusCode = 404; res.end() })
})
server.listen(0, '127.0.0.1', async () => {
  const url = `http://127.0.0.1:${server.address().port}`
  const browser = await chromium.launch()
  await mkdir(SHOT_DIR, { recursive: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await page.goto(url, { waitUntil: 'load' })
  await page.waitForSelector('.topbar')
  await page.waitForSelector('.react-flow__node, .canvas-empty')
  // The example is open (the welcome of the first visit). The map, the properties of a block, and the header.
  await page.click('#palette-tab-map').catch(() => undefined)
  await page.waitForTimeout(400)
  await page.screenshot({ path: join(SHOT_DIR, 'before-1440-map.png') })
  const node = page.locator('.react-flow__node').first()
  if ((await node.count()) > 0) {
    await node.click()
    await page.waitForTimeout(400)
    await page.screenshot({ path: join(SHOT_DIR, 'before-1440-properties.png') })
    // The context menu of a block, where Start a diagram for it… used to stand.
    await node.click({ button: 'right' })
    await page.waitForSelector('[role="menuitem"]', { timeout: 5000 }).catch(() => undefined)
    await page.screenshot({ path: join(SHOT_DIR, 'before-1440-context-menu.png') })
  }
  await page.setViewportSize({ width: 1000, height: 800 })
  await page.waitForTimeout(400)
  await page.screenshot({ path: join(SHOT_DIR, 'before-1000-map.png') })
  await browser.close()
  server.close()
  process.exit(0)
})
