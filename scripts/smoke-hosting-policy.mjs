/*
 * Opens the build under the Content-Security-Policy that firebase.json gives the live app. A first visit is not enough:
 * the app checks a saved diagram against a schema it compiles with eval, so a policy without 'unsafe-eval' breaks the
 * page only when it is opened again. Also checks that the policy still refuses scripts the app did not ship.
 *
 * Run `bun --bun run vite build`, then `bun scripts/smoke-hosting-policy.mjs`. SMOKE_BROWSER names another browser.
 */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, firefox, webkit } from 'playwright'

const DIST = resolve(fileURLToPath(new URL('../dist', import.meta.url)))
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' }

const { hosting } = JSON.parse(await readFile(new URL('../firebase.json', import.meta.url), 'utf8'))
const policy = hosting.find((site) => site.site === 'sruja-app').headers.flatMap((rule) => rule.headers).find((header) => header.key === 'Content-Security-Policy')?.value
assert.ok(policy, 'firebase.json enforces a policy for the app')

const server = createServer(async (request, response) => {
  try {
    const { pathname } = new URL(request.url, 'http://localhost')
    const file = resolve(DIST, pathname === '/' ? 'index.html' : `.${pathname}`)
    if (!file.startsWith(DIST)) return void response.writeHead(403).end()
    const body = await readFile(file)
    response.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Content-Security-Policy': policy }).end(body)
  } catch {
    response.writeHead(404).end()
  }
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const url = `http://127.0.0.1:${server.address().port}/`

const browser = await { chromium, firefox, webkit }[process.env.SMOKE_BROWSER ?? 'chromium'].launch()
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.addInitScript(() => {
    window.refusedByPolicy = []
    document.addEventListener('securitypolicyviolation', (event) => window.refusedByPolicy.push(`${event.effectiveDirective} ${event.blockedURI}`))
  })
  const blocks = page.locator('.react-flow__node')
  const checkOpened = async (when) => {
    await blocks.first().waitFor({ timeout: 15_000 }).catch(() => assert.fail(`${when}: no block is drawn. ${errors.join('; ')}`))
    assert.deepEqual(await page.evaluate(() => window.refusedByPolicy), [], `${when}: the policy refuses nothing of the app`)
    return blocks.count()
  }

  await page.goto(`${url}?example=orders`)
  const drawn = await checkOpened('first visit')
  await page.waitForFunction(() => localStorage.getItem('sruja')?.includes('"nodes":[{'))
  await page.goto(url)
  assert.equal(await checkOpened('second visit'), drawn)
  await page.reload()
  assert.equal(await checkOpened('reload'), drawn)

  const ran = await page.evaluate(async () => {
    const inline = document.createElement('script')
    inline.textContent = 'window.inlineScriptRan = true'
    document.body.append(inline)
    const other = document.createElement('script')
    other.src = 'https://scripts.example/other.js'
    const refused = new Promise((done) => document.addEventListener('securitypolicyviolation', (event) => event.blockedURI === other.src && done(true)))
    document.body.append(other)
    return { inline: window.inlineScriptRan === true, otherSiteRefused: await Promise.race([refused, new Promise((done) => setTimeout(done, 3000, false))]) }
  })
  assert.deepEqual(ran, { inline: false, otherSiteRefused: true }, 'a script the app did not ship is refused')
  // Opening a player on the app origin must not replace the reader's open drawing.
  // Let the editor finish its normal save on pagehide before measuring storage.
  await page.goto(url + 'favicon.svg')
  const saved = await page.evaluate(() => localStorage.getItem('sruja'))
  await page.goto(url + 'embed.html?example=system-banking-lag')
  await page.getByRole('list', { name: 'Example request path' }).waitFor()
  assert.equal(await page.getByRole('slider').inputValue(), '0')
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await page.getByRole('button', { name: 'Pause' }).click()
  await checkOpened('embedded player')
  assert.equal(await page.getByRole('slider').inputValue(), '1')
  await page.getByRole('button', { name: 'Next step' }).click()
  assert.equal(await page.getByRole('slider').inputValue(), '2')
  // Step two times out. Its dot must start now, even on an SVG older than the animation.
  const edge = page.locator('.react-flow__edge.is-travelling').first()
  await edge.evaluate(group => {
    const svg = group.ownerSVGElement
    svg.pauseAnimations()
    svg.setCurrentTime(10)
  })
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  const distance = await edge.locator('.link__dot').evaluate(async dot => {
    const svg = dot.ownerSVGElement
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const start = dot.getCTM()
    svg.setCurrentTime(10.8)
    await new Promise(resolve => requestAnimationFrame(resolve))
    const end = dot.getCTM()
    svg.unpauseAnimations()
    return Math.hypot(end.e - start.e, end.f - start.f)
  })
  assert.ok(distance > 1, 'the timeout dot moves during its first second')
  assert.equal(await page.evaluate(() => localStorage.getItem('sruja')), saved)
  assert.deepEqual(errors, [])
  console.log(`The app opens, reopens and reloads with ${drawn} blocks under its own policy.`)
} finally {
  await browser.close()
  server.close()
}
