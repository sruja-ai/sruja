/*
 * Walks the standalone bundle the way a private network would meet it (issue #287): the archive is
 * unpacked and served from a folder of its own, the browser arrives fresh, and every request that
 * would leave the serving origin is blocked and counted. The walk creates, edits, saves, reloads,
 * downloads and reimports a diagram, follows a deep link, opens an unknown path and a share link,
 * asks for a policy URL and imports a local policy instead, and restores two unrelated diagrams
 * in a fresh browser. It passes only when nothing but the policy address it typed was asked of
 * the outside, no cloud row was offered and no page went wrong. Run
 * `node scripts/package-standalone.mjs` first, then `node scripts/smoke-standalone.mjs`; a bundle
 * made by hand is packaged with SMOKE_STANDALONE=<path to .tar.gz>.
 */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { access, mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { chromium } from 'playwright'
import pkg from '../package.json' with { type: 'json' }
import { RELEASE_DIR, bundleName } from './package-standalone.mjs'
import { checkStartupScript } from './smoke-startup-script.mjs'

const run = promisify(execFile)
const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))

const TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.ico', 'image/x-icon'],
  ['.json', 'application/json'],
])

/**
 * Serves the unpacked bundle the way the guide tells a host to: files by their path, and every
 * other path back to the app's own. A rewrite to index.html is not offered here on purpose —
 * the bundle finds its files relative to the page, so a rewrite under another path would 404.
 */
function serve(dir) {
  const server = createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname)
      const file = resolve(dir, pathname === '/' ? 'index.html' : `.${pathname}`)
      const inside = relative(dir, file)
      if (inside.startsWith('..') || isAbsolute(inside)) return void response.writeHead(403).end()
      const body = await readFile(file)
      response.writeHead(200, { 'Content-Type': TYPES.get(extname(file)) ?? 'application/octet-stream' })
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

/** Finds the packaged archive: the one of this checkout's version, or the one SMOKE_STANDALONE names. */
async function findTarball() {
  const named = process.env.SMOKE_STANDALONE ? resolve(process.env.SMOKE_STANDALONE) : join(ROOT, RELEASE_DIR, bundleName(pkg.version))
  try {
    await access(named)
    return named
  } catch {
    throw new Error(`No bundle at ${named}. Run node scripts/package-standalone.mjs first, or set SMOKE_STANDALONE.`)
  }
}

const page_ = 'Orders service'

/** One walk, from an empty browser to a share link that cannot open here. */
async function walk(browser, url) {
  const origin = new URL(url).origin
  const outside = []
  const wrong = []
  // Each visit is a browser with nothing kept in it: a fresh context carries no storage from the
  // last one, which is what a person meets in a browser that was never used.
  const visit = async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' })
    context.setDefaultTimeout(8000)
    await context.route('**/*', (route) => {
      const asked = new URL(route.request().url())
      if (asked.origin === origin) return route.continue()
      outside.push(asked.href)
      return route.abort('blockedbyclient')
    })
    const page = await context.newPage()
    page.on('pageerror', (error) => wrong.push(error.message))
    return { context, page }
  }

  const { context, page } = await visit()
  const button = (name) => page.getByRole('button', { name, exact: true })

  // Create, edit, save, reload: the work comes back from the browser's own storage.
  await page.goto(url)
  await page.locator('.topbar').waitFor()
  // A build with no share service offers no Share row.
  assert.equal(await page.getByRole('button', { name: /^(Share|Publish)$/ }).count(), 0, 'a Share row is on a build with no share service')
  await button('Add a block').press('Enter')
  await page.getByRole('textbox', { name: 'Search for a block to add' }).fill('Service')
  await page.keyboard.press('Enter')
  const node = page.locator('.react-flow__node').first()
  await node.waitFor()
  await node.click()
  const name = page.locator('.form').getByLabel('Name', { exact: true })
  await name.waitFor()
  await name.fill(page_)
  // The name field commits what was typed on Enter or when it is left, not on each key.
  await name.press('Enter')
  await page.reload()
  await page.locator('.react-flow__node', { hasText: page_ }).waitFor()

  // The deep link the app offers opens the same place from a page of its own.
  const deep = new URL(page.url())
  assert(deep.searchParams.get('system'), 'the open diagram did not name its system in the address')
  const linked = await context.newPage()
  linked.on('pageerror', (error) => wrong.push(error.message))
  await linked.goto(`${origin}${deep.pathname}${deep.search}`)
  await linked.locator('.react-flow__node', { hasText: page_ }).waitFor()
  await linked.close()

  // Download the diagram as a file, and open that file again. A download carries the open
  // diagram and the diagrams it opens, never an unrelated one.
  const downloadDiagram = async () => {
    await button('More').click()
    // A cloud build adds a Drive row here; an offline one must not.
    assert.equal(await page.getByRole('button', { name: /^Save to Google Drive/ }).count(), 0, 'a Google Drive row is on a build with no Drive settings')
    const download = page.waitForEvent('download')
    // The row's name carries its hint and shortcut after the label, so the match is by how the name starts.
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
  const kept = await downloadDiagram()
  assert(kept.includes(page_), 'the downloaded file does not carry the diagram drawn here')
  JSON.parse(kept)

  // Open the file into an empty diagram, so the import is what puts it back. The Library button's
  // name carries the system on show after it, so the match is by how the name starts.
  await page.getByRole('button', { name: /Library/ }).click()
  assert.equal(await page.getByRole('button', { name: /^Open from Google Drive/ }).count(), 0, 'a Google Drive row is on a build with no Drive settings')
  await button('New').click()
  await page.locator('.react-flow__node', { hasText: page_ }).waitFor({ state: 'detached' })
  await page.getByRole('button', { name: /Library/ }).click()
  await page.locator('#diagram-file').setInputFiles({ name: 'diagram.json', mimeType: 'application/json', buffer: Buffer.from(kept) })
  await page.locator('.react-flow__node', { hasText: page_ }).waitFor()
  await page.keyboard.press('Escape')

  // A second, unrelated diagram has its own file: the backup advice is one download per diagram.
  const secondDiagram = 'Payments service'
  await page.getByRole('button', { name: /Library/ }).click()
  await button('New').click()
  await button('Add a block').press('Enter')
  await page.getByRole('textbox', { name: 'Search for a block to add' }).fill('Database')
  await page.keyboard.press('Enter')
  const second = page.locator('.react-flow__node').first()
  await second.waitFor()
  await second.click()
  const secondName = page.locator('.form').getByLabel('Name', { exact: true })
  await secondName.waitFor()
  await secondName.fill(secondDiagram)
  await secondName.press('Enter')
  const keptSecond = await downloadDiagram()
  assert(keptSecond.includes(secondDiagram), 'the second diagram was not in its own file')
  assert(!keptSecond.includes(page_), 'a download carried an unrelated diagram')

  // A path the bundle does not hold lands back at the app, not on a broken page.
  await page.goto(new URL('no/such/path', url).href)
  await page.locator('.topbar').waitFor()
  assert.equal(new URL(page.url()).pathname, '/', 'an unknown path did not land back at the app')

  // A share link has nothing to answer it here: it says so, and asks nothing outside. The address
  // differs from the page's own so the browser loads the page again and the app reads the link.
  await page.goto(`${origin}/?arriving=share#s=${'a'.repeat(16)}&k=${'k'.repeat(43)}`)
  await page.locator('.toast').filter({ hasText: 'did not answer' }).waitFor()

  // The one outside request the bundle can make is one a person asks for: a policy fetched from
  // an address. It is asked for here, refused by the blocked network, and a local policy file is
  // imported instead.
  await button('More').click()
  await page.getByRole('button', { name: /^Check against a policy/ }).click()
  await page.locator('#policy-url').fill('https://example.invalid/policy.json')
  await page.getByRole('button', { name: 'Fetch', exact: true }).click()
  await page.locator('.policy__said--wrong').filter({ hasText: 'could not be fetched' }).waitFor()
  const policy = JSON.parse(await readFile(join(ROOT, 'src/packs/policies/dpdp-basics.json'), 'utf8'))
  policy.id = `${policy.id}-smoke`
  await page.locator('#policy-file').setInputFiles({ name: 'policy.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(policy)) })
  await page.locator('.policy__said').filter({ hasText: 'Import complete.' }).waitFor()
  await page.keyboard.press('Escape')

  await page.close()
  await context.close()

  // A browser with nothing kept in it: both downloaded files are opened again
  // and each diagram is there. One file per diagram is what makes both come back, and the first
  // one stays kept while the second is open.
  const restore = await visit()
  await restore.page.goto(url)
  await restore.page.locator('.topbar').waitFor()
  const links = new Map()
  for (const [text, name] of [[kept, page_], [keptSecond, secondDiagram]]) {
    await restore.page.getByRole('button', { name: /Library/ }).click()
    await restore.page.locator('#diagram-file').setInputFiles({ name: 'diagram.json', mimeType: 'application/json', buffer: Buffer.from(text) })
    await restore.page.locator('.react-flow__node', { hasText: name }).waitFor()
    links.set(name, restore.page.url())
  }
  // Each diagram opens again from its own link, after the other was imported beside it.
  for (const [name, link] of links) {
    await restore.page.goto(link)
    await restore.page.locator('.react-flow__node', { hasText: name }).waitFor()
  }
  await restore.page.close()
  await restore.context.close()

  assert.deepEqual(outside, ['https://example.invalid/policy.json'], 'the only request outside the serving origin was the policy address the walk asked for')
  assert.deepEqual(wrong, [], 'the page went wrong during the walk')
}

const tarball = await findTarball()
const unpacked = await mkdtemp(join(tmpdir(), 'smoke-standalone-'))
try {
  await run('tar', ['-xzf', tarball, '-C', unpacked])
  const { server, url } = await serve(unpacked)
  const browser = await chromium.launch()
  try {
    await walk(browser, url)
    // The page's own message when a file the app cannot start without does not arrive (issue #656) is in this page too.
    await checkStartupScript(browser, url)
    console.log(`smoke-standalone: the bundle at ${tarball} walked clean at ${url}`)
    console.log('smoke-standalone: the only request outside the serving origin was the policy address the walk typed; create, edit, save, reload, deep link, download, reimport, two-diagram backup, unknown path and share link all held')
  } finally {
    await browser.close()
    server.close()
  }
} finally {
  await rm(unpacked, { recursive: true, force: true })
}
