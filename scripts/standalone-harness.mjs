/*
 * Shared harness for the walks over the packaged standalone bundle (issues #287, #874 and #1084):
 * it serves an unpacked archive from its own folder, and opens browser profiles whose every
 * request outside the serving origin is blocked and counted, so a walk can prove what the bundle
 * asked for and nothing more.
 */
import assert from 'node:assert/strict'
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, isAbsolute, join, relative, resolve } from 'node:path'

const TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.ico', 'image/x-icon'],
  ['.json', 'application/json'],
  ['.md', 'text/markdown; charset=utf-8'],
])

/** What a walk records about one session's requests: what stayed, what was blocked, what broke. */
export function newTracker() {
  return { sameOrigin: 0, outside: [], wrong: [] }
}

/** Serves files from `dir` (re-resolving symlinks per request) and redirects unknown paths to `/`. */
export function serve(dir) {
  const server = createServer(async (request, response) => {
    try {
      const rootReal = await realpath(dir)
      const pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname)
      const fileReal = await realpath(resolve(rootReal, pathname === '/' ? 'index.html' : `.${pathname}`))
      const inside = relative(rootReal, fileReal)
      if (inside.startsWith('..') || isAbsolute(inside)) return void response.writeHead(403).end()
      const body = await readFile(fileReal)
      response.writeHead(200, { 'Content-Type': TYPES.get(extname(fileReal)) ?? 'application/octet-stream', 'Cache-Control': 'no-store' })
      response.end(body)
    } catch {
      response.writeHead(302, { Location: '/' })
      response.end()
    }
  })
  return new Promise((done, broken) => {
    server.once('error', broken)
    server.listen(0, '127.0.0.1', () => done({ server, url: `http://127.0.0.1:${server.address().port}/` }))
  })
}

/** Fresh browser context that blocks and counts every request leaving `origin`. The profile sizes it:
 * `touch` walks with a finger at a phone width, and the desktop default stays 1280×800. */
export async function openIsolatedContext(browser, origin, tracker, { width = 1280, height = 800, touch = false, isMobile = false } = {}) {
  const context = await browser.newContext({
    viewport: { width, height },
    hasTouch: touch,
    ...(isMobile ? { isMobile } : {}),
    reducedMotion: 'reduce',
  })
  context.setDefaultTimeout(8000)
  await context.route('**/*', (route) => {
    const asked = new URL(route.request().url())
    if (asked.origin === origin) {
      tracker.sameOrigin += 1
      return route.continue()
    }
    tracker.outside.push(asked.href)
    return route.abort('blockedbyclient')
  })
  const page = await context.newPage()
  page.on('pageerror', (error) => tracker.wrong.push(error.message))
  return { context, page }
}

/** Imports `backups` as diagram files through the Library, and answers with each imported diagram's
 * address. With `resumeOverview`, a phone that lands the import on the system overview (#932) is
 * resumed to the canvas, where the imported blocks stand. */
export async function importBackups(page, url, backups, { resumeOverview = false } = {}) {
  await page.goto(url)
  await page.locator('.topbar').waitFor()
  const links = []
  for (const [text, label] of backups) {
    await page.getByRole('button', { name: /Library/ }).click()
    await page.locator('#diagram-file').setInputFiles({ name: 'diagram.json', mimeType: 'application/json', buffer: Buffer.from(text) })
    if (resumeOverview) {
      const onOverview = await page.locator('.ovpage')
        .waitFor({ state: 'visible', timeout: 2500 })
        .then(() => true)
        .catch(() => false)
      if (onOverview) await page.getByRole('button', { name: /Resume diagram/ }).click()
    }
    await page.locator('.react-flow__node', { hasText: label }).waitFor()
    links.push([label, page.url()])
  }
  return links
}

/** Downloads the open diagram through More, as a person would keep a copy, and answers with the file's text. */
export async function downloadCurrentDiagram(page) {
  await page.getByRole('button', { name: 'More', exact: true }).click()
  assert.equal(await page.getByRole('button', { name: /^Save to Google Drive/ }).count(), 0, 'a Google Drive row is on a build with no Drive settings')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: /^Download/ }).click()
  const dir = await mkdtemp(join(tmpdir(), 'smoke-standalone-'))
  try {
    const file = join(dir, 'diagram.json')
    await (await download).saveAs(file)
    return await readFile(file, 'utf8')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
