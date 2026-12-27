/*
 * Walks the standalone bundle the way a private network would meet it (issue #287): unpacks and
 * serves the archive from its own folder with outbound requests blocked and counted. Exercises
 * create, edit, save, reload, deep link, export, reimport, two-diagram backup, unknown-path
 * redirect, share-link refusal, blocked policy URL fetch, and local policy file import.
 *
 * Run `node scripts/package-standalone.mjs`, then `node scripts/smoke-standalone.mjs`. Set
 * `SMOKE_STANDALONE=<tarball>` to pick a bundle. Set `SMOKE_STANDALONE_UPGRADE=<newer tarball>`
 * alongside it to rehearse symlink upgrade, diagram/finding comparison, rollback to the original
 * archive, and restore from the untouched pre-upgrade backup (issue #874). Upgrade mode requires
 * a valid sibling `SHA256SUMS.txt` for both archives before launching the browser or extracting;
 * single-archive mode checks one when present.
 */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { access, mkdir, mkdtemp, readFile, realpath, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { chromium } from 'playwright'
import pkg from '../package.json' with { type: 'json' }
import { RELEASE_DIR, SUMS_NAME, bundleName, sha256 } from './package-standalone.mjs'
import { checkStartupScript } from './smoke-startup-script.mjs'

const run = promisify(execFile)
const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))
const FIRST_NAME = 'Orders service'
const SECOND_NAME = 'Payments service'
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

/** Serves files from `dir` (re-resolving symlinks per request) and redirects unknown paths to `/`. */
function serve(dir) {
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

async function resolveTarball(value, label) {
  const named = value ? resolve(value) : join(ROOT, RELEASE_DIR, bundleName(pkg.version))
  await access(named).catch(() => {
    throw new Error(`No ${label} bundle at ${named}. Run node scripts/package-standalone.mjs first, or set the path explicitly.`)
  })
  return named
}

/** Verifies the archive against a sibling SHA256SUMS.txt; fails when missing if `required` is set. */
async function verifySiblingChecksum(tarball, { required = false } = {}) {
  const digest = await sha256(tarball)
  const sumsPath = join(dirname(tarball), SUMS_NAME)
  try {
    await access(sumsPath)
  } catch {
    if (required) throw new Error(`Missing required checksum manifest ${sumsPath} for ${basename(tarball)}`)
    return { checked: false, digest, sumsPath: null }
  }
  const target = basename(tarball)
  const matches = (await readFile(sumsPath, 'utf8')).split(/\r?\n/)
    .map((line) => line.trim().match(/^([0-9a-f]{64})\s+\*?(.+)$/i))
    .filter((parts) => parts && parts[2] === target)
  assert.equal(matches.length, 1, `${sumsPath} must contain exactly one checksum entry for ${target} (found ${matches.length})`)
  assert.equal(digest, matches[0][1].toLowerCase(), `SHA-256 mismatch for ${target}: expected ${matches[0][1]}, got ${digest}`)
  return { checked: true, digest, sumsPath }
}

/** Fresh browser context that blocks and counts every request leaving `origin`. */
async function openIsolatedContext(browser, origin, tracker) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' })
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

async function assertNoCloudRows(page) {
  assert.equal(await page.getByRole('button', { name: /^(Share|Publish)$/ }).count(), 0, 'a Share row is on a build with no share service')
  await page.getByRole('button', { name: 'More', exact: true }).click()
  assert.equal(await page.getByRole('button', { name: /^Save to Google Drive/ }).count(), 0, 'a Google Drive row is on a build with no Drive settings')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /Library/ }).click()
  assert.equal(await page.getByRole('button', { name: /^Open from Google Drive/ }).count(), 0, 'a Google Drive row is on a build with no Drive settings')
  await page.keyboard.press('Escape')
}

async function captureDiagramSnapshot(page, link) {
  await page.goto(link)
  await page.locator('.topbar').waitFor()
  await page.locator('.react-flow__node').first().waitFor()
  const reviewTab = page.getByRole('tab', { name: /Review/ })
  if (await reviewTab.count()) await reviewTab.click()
  else await page.locator('#review-trigger').click()
  await page.locator('.review').waitFor()
  return page.evaluate(async () => {
    const storageKeys = Object.keys(localStorage).filter((key) => key.startsWith('sruja')).sort()
    const parsed = localStorage.getItem('sruja') ? JSON.parse(localStorage.getItem('sruja')) : null
    const diagrams = (parsed?.diagrams ?? []).map((d) => ({
      id: d.id, name: d.name, edgeCount: (d.model?.edges ?? []).length,
      nodes: (d.model?.nodes ?? []).map((n) => ({ id: n.id, name: n.name, type: n.type })).sort((a, b) => a.id.localeCompare(b.id)),
    })).sort((a, b) => a.id.localeCompare(b.id))
    const findings = Array.from(document.querySelectorAll('.finding[data-question]'))
      .map((el) => `${el.getAttribute('data-question')?.split(':').slice(0, 3).join(':')} :: ${el.textContent?.replace(/\s+/g, ' ').trim() ?? ''}`)
      .sort()
    const noticeRes = await fetch('/STANDALONE.md', { cache: 'no-store' })
    const notice = noticeRes.ok ? (await noticeRes.text()).split(/\r?\n/).filter(Boolean).slice(0, 2).join(' | ') : ''
    return { storageKeys, unreadablePresent: storageKeys.includes('sruja:unreadable'), diagrams, findings, notice }
  })
}

function assertDiagramsPreserved(before, after, phase, byId = true) {
  assert.equal(after.unreadablePresent, false, `${phase}: app set aside an unreadable save under sruja:unreadable`)
  if (byId) {
    const afterById = new Map(after.diagrams.map((diagram) => [diagram.id, diagram]))
    for (const prev of before.diagrams) {
      const next = afterById.get(prev.id)
      assert(next, `${phase}: diagram ${prev.id} (${prev.name}) is missing`)
      assert.equal(next.name, prev.name, `${phase}: diagram ${prev.id} name changed`)
      assert.deepEqual(next.nodes, prev.nodes, `${phase}: nodes changed for diagram ${prev.id}`)
      assert.equal(next.edgeCount, prev.edgeCount, `${phase}: edge count changed for diagram ${prev.id}`)
    }
    return
  }
  const shape = (d) => JSON.stringify({ nodes: d.nodes.map((n) => [n.name, n.type]).sort(), edgeCount: d.edgeCount })
  const restored = new Set(after.diagrams.map(shape))
  for (const prev of before.diagrams.filter((d) => d.nodes.length > 0)) {
    assert(restored.has(shape(prev)), `${phase}: restored workspace is missing diagram content for ${prev.name}`)
  }
}

function diffFindings(before, after) {
  const prevSet = new Set(before.findings)
  const nextSet = new Set(after.findings)
  return {
    unchanged: before.findings.filter((item) => nextSet.has(item)).length,
    added: after.findings.filter((item) => !prevSet.has(item)),
    removed: before.findings.filter((item) => !nextSet.has(item)),
  }
}

async function importBackups(page, url, backups) {
  await page.goto(url)
  await page.locator('.topbar').waitFor()
  const links = []
  for (const [text, label] of backups) {
    await page.getByRole('button', { name: /Library/ }).click()
    await page.locator('#diagram-file').setInputFiles({ name: 'diagram.json', mimeType: 'application/json', buffer: Buffer.from(text) })
    await page.locator('.react-flow__node', { hasText: label }).waitFor()
    links.push([label, page.url()])
  }
  return links
}

async function createNamedBlock(page, kind, label) {
  await page.locator('#empty-add-block').press('Enter')
  await page.getByRole('combobox', { name: 'Search for a block to add' }).fill(kind)
  await page.keyboard.press('Enter')
  const node = page.locator('.react-flow__node').first()
  await node.waitFor()
  await node.click()
  const name = page.locator('.form').getByLabel('Name', { exact: true })
  await name.waitFor()
  await name.fill(label)
  await name.press('Enter')
}

async function downloadCurrentDiagram(page) {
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

/** One full standalone walk, from an empty browser to restoring two exported diagram files. */
async function walk(browser, url) {
  const origin = new URL(url).origin
  const tracker = { sameOrigin: 0, outside: [], wrong: [] }
  const { context, page } = await openIsolatedContext(browser, origin, tracker)
  const button = (name) => page.getByRole('button', { name, exact: true })

  await page.goto(url)
  await page.locator('.topbar').waitFor()
  assert.equal(await page.getByRole('button', { name: /^(Share|Publish)$/ }).count(), 0, 'a Share row is on a build with no share service')
  await createNamedBlock(page, 'Service', FIRST_NAME)
  await page.reload()
  await page.locator('.react-flow__node', { hasText: FIRST_NAME }).waitFor()

  const deep = new URL(page.url())
  assert(deep.searchParams.get('system'), 'the open diagram did not name its system in the address')
  const linked = await context.newPage()
  linked.on('pageerror', (error) => tracker.wrong.push(error.message))
  await linked.goto(`${origin}${deep.pathname}${deep.search}`)
  await linked.locator('.react-flow__node', { hasText: FIRST_NAME }).waitFor()
  await linked.close()

  const kept = await downloadCurrentDiagram(page)
  assert(kept.includes(FIRST_NAME), 'the downloaded file does not carry the diagram drawn here')
  JSON.parse(kept)

  await page.getByRole('button', { name: /Library/ }).click()
  assert.equal(await page.getByRole('button', { name: /^Open from Google Drive/ }).count(), 0, 'a Google Drive row is on a build with no Drive settings')
  await button('New').click()
  await page.locator('.react-flow__node', { hasText: FIRST_NAME }).waitFor({ state: 'detached' })
  await page.getByRole('button', { name: /Library/ }).click()
  await page.locator('#diagram-file').setInputFiles({ name: 'diagram.json', mimeType: 'application/json', buffer: Buffer.from(kept) })
  await page.locator('.react-flow__node', { hasText: FIRST_NAME }).waitFor()
  await page.keyboard.press('Escape')

  await page.getByRole('button', { name: /Library/ }).click()
  await button('New').click()
  await createNamedBlock(page, 'Database', SECOND_NAME)
  const keptSecond = await downloadCurrentDiagram(page)
  assert(keptSecond.includes(SECOND_NAME), 'the second diagram was not in its own file')
  assert(!keptSecond.includes(FIRST_NAME), 'a download carried an unrelated diagram')

  await page.goto(new URL('no/such/path', url).href)
  await page.locator('.topbar').waitFor()
  assert.equal(new URL(page.url()).pathname, '/', 'an unknown path did not land back at the app')

  await page.goto(`${origin}/?arriving=share#s=${'a'.repeat(16)}&k=${'k'.repeat(43)}`)
  await page.locator('.toast').filter({ hasText: 'did not answer' }).waitFor()

  await button('More').click()
  await button('Advanced tools').click()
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

  const restore = await openIsolatedContext(browser, origin, tracker)
  const links = await importBackups(restore.page, url, [[kept, FIRST_NAME], [keptSecond, SECOND_NAME]])
  for (const [label, link] of links) {
    await restore.page.goto(link)
    await restore.page.locator('.react-flow__node', { hasText: label }).waitFor()
  }
  await restore.page.close()
  await restore.context.close()

  assert.deepEqual(tracker.outside, ['https://example.invalid/policy.json'], 'the only request outside the serving origin was the policy address the walk asked for')
  assert.deepEqual(tracker.wrong, [], 'the page went wrong during the walk')
  return { kept, keptSecond, tracker }
}

async function rehearseUpgradeAndRollback(browser, { oldTarball, newTarball, oldCheck, newCheck }) {
  const hostRoot = await mkdtemp(join(tmpdir(), 'smoke-standalone-host-'))
  const [oldDir, newDir, currentLink] = [join(hostRoot, 'releases', 'old'), join(hostRoot, 'releases', 'new'), join(hostRoot, 'sruja')]
  const timings = {}
  const mark = () => performance.now()
  try {
    let t = mark()
    await Promise.all([mkdir(oldDir, { recursive: true }), mkdir(newDir, { recursive: true })])
    await run('tar', ['-xzf', oldTarball, '-C', oldDir])
    await run('tar', ['-xzf', newTarball, '-C', newDir])
    await run('ln', ['-sfn', oldDir, currentLink])
    timings.installMs = Math.round(mark() - t)
    const { server, url } = await serve(currentLink)
    const origin = new URL(url).origin
    try {
      t = mark()
      const baseline = await walk(browser, url)
      timings.initialWalkMs = Math.round(mark() - t)
      const untouchedBackups = [[baseline.kept, FIRST_NAME], [baseline.keptSecond, SECOND_NAME]]
      const lifecycleTracker = { sameOrigin: 0, outside: [], wrong: [] }
      const lifecycle = await openIsolatedContext(browser, origin, lifecycleTracker)
      const links = await importBackups(lifecycle.page, url, untouchedBackups)
      const captureAll = async () => {
        const result = new Map()
        for (const [label, link] of links) result.set(label, await captureDiagramSnapshot(lifecycle.page, link))
        return result
      }
      const before = await captureAll()
      const oldNotice = before.get(FIRST_NAME).notice
      t = mark()
      await run('ln', ['-sfn', newDir, currentLink])
      const afterUpgrade = await captureAll()
      const newNotice = afterUpgrade.get(FIRST_NAME).notice
      assert.notEqual(newNotice, oldNotice, 'upgrade symlink switch did not serve the new STANDALONE.md notice')
      await assertNoCloudRows(lifecycle.page)
      const upgradeFindings = Object.fromEntries(links.map(([label]) => {
        assertDiagramsPreserved(before.get(label), afterUpgrade.get(label), `upgrade (${label})`)
        return [label, diffFindings(before.get(label), afterUpgrade.get(label))]
      }))
      timings.upgradeMs = Math.round(mark() - t)
      t = mark()
      await run('ln', ['-sfn', oldDir, currentLink])
      const afterRollback = await captureAll()
      assert.equal(afterRollback.get(FIRST_NAME).notice, oldNotice, 'rollback symlink switch did not restore the original STANDALONE.md notice')
      await assertNoCloudRows(lifecycle.page)
      const rollbackFindings = {}
      for (const [label] of links) {
        assertDiagramsPreserved(before.get(label), afterRollback.get(label), `rollback (${label})`)
        const diff = diffFindings(before.get(label), afterRollback.get(label))
        assert.deepEqual(diff.added, [], `rollback (${label}): unexpected findings added`)
        assert.deepEqual(diff.removed, [], `rollback (${label}): findings missing after rollback`)
        rollbackFindings[label] = diff
      }
      timings.rollbackMs = Math.round(mark() - t)
      await lifecycle.page.close()
      await lifecycle.context.close()
      assert.deepEqual(lifecycleTracker.outside, [], 'upgrade/rollback session attempted outside-origin requests')
      assert.deepEqual(lifecycleTracker.wrong, [], 'upgrade/rollback session recorded page errors')

      t = mark()
      const restoreTracker = { sameOrigin: 0, outside: [], wrong: [] }
      const restore = await openIsolatedContext(browser, origin, restoreTracker)
      const restoredLinks = await importBackups(restore.page, url, untouchedBackups)
      for (const [label, link] of restoredLinks) {
        const restored = await captureDiagramSnapshot(restore.page, link)
        assertDiagramsPreserved(before.get(label), restored, `backup restore (${label})`, false)
        assert.equal(restored.notice, oldNotice, 'backup restore did not run on the rolled-back original release')
        const diff = diffFindings(before.get(label), restored)
        assert.deepEqual(diff.added, [], `backup restore (${label}): unexpected findings added`)
        assert.deepEqual(diff.removed, [], `backup restore (${label}): findings missing`)
      }
      timings.backupRestoreMs = Math.round(mark() - t)
      await restore.page.close()
      await restore.context.close()
      assert.deepEqual(restoreTracker.outside, [], 'backup restore attempted outside-origin requests')
      assert.deepEqual(restoreTracker.wrong, [], 'backup restore recorded page errors')

      await checkStartupScript(browser, url)
      const storageKeys = Object.fromEntries([['beforeUpgrade', before], ['afterUpgrade', afterUpgrade], ['afterRollback', afterRollback]].map(([k, m]) => [k, m.get(FIRST_NAME).storageKeys]))
      const network = {
        initialWalk: { sameOrigin: baseline.tracker.sameOrigin, blockedOutside: baseline.tracker.outside },
        upgradeRollback: { sameOrigin: lifecycleTracker.sameOrigin, blockedOutside: lifecycleTracker.outside },
        backupRestore: { sameOrigin: restoreTracker.sameOrigin, blockedOutside: restoreTracker.outside },
      }
      console.log('smoke-standalone: upgrade and rollback rehearsal passed')
      console.log(JSON.stringify({
        node: process.version, chromium: browser.version(), origin, timings, storageKeys, upgradeFindings, rollbackFindings, network,
        old: { path: oldTarball, checksumVerified: oldCheck.checked, sha256: oldCheck.digest, notice: oldNotice },
        upgrade: { path: newTarball, checksumVerified: newCheck.checked, sha256: newCheck.digest, notice: newNotice },
      }, null, 2))
    } finally { server.close() }
  } finally { await rm(hostRoot, { recursive: true, force: true }) }
}

const upgradeValue = process.env.SMOKE_STANDALONE_UPGRADE
const oldTarball = await resolveTarball(process.env.SMOKE_STANDALONE, 'standalone')
const oldCheck = await verifySiblingChecksum(oldTarball, { required: Boolean(upgradeValue) })
const newTarball = upgradeValue ? await resolveTarball(upgradeValue, 'upgrade standalone') : null
const newCheck = newTarball ? await verifySiblingChecksum(newTarball, { required: true }) : null
const browser = await chromium.launch()
try {
  if (newTarball && newCheck) {
    await rehearseUpgradeAndRollback(browser, { oldTarball, newTarball, oldCheck, newCheck })
  } else {
    const unpacked = await mkdtemp(join(tmpdir(), 'smoke-standalone-'))
    try {
      await run('tar', ['-xzf', oldTarball, '-C', unpacked])
      const { server, url } = await serve(unpacked)
      try {
        const result = await walk(browser, url)
        await checkStartupScript(browser, url)
        console.log(`smoke-standalone: ${oldTarball} walked clean at ${url} (checksum ${oldCheck.checked ? 'verified' : 'not checked'}, ${result.tracker.sameOrigin} same-origin requests)`)
        console.log('smoke-standalone: the only request outside the serving origin was the policy address the walk typed; create, edit, save, reload, deep link, download, reimport, two-diagram backup, unknown path and share link all held')
      } finally { server.close() }
    } finally { await rm(unpacked, { recursive: true, force: true }) }
  }
} finally { await browser.close() }
