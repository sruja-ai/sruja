import assert from 'node:assert/strict'
import { createReadStream } from 'node:fs'
import { readFile, readdir } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join, resolve } from 'node:path'
import { chromium, firefox, webkit } from 'playwright'

const OUTLINE = 'Client app\n  Orders API'
const DIST = resolve(process.env.SMOKE_DIST ?? 'dist')
const MIME = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.json', 'application/json'],
  ['.woff2', 'font/woff2'],
])

/** Builds an allowlist of files under dist/ so request paths never reach the filesystem directly. */
async function collectFiles(root, prefix = '') {
  const files = new Map()
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const rel = `${prefix}/${entry.name}`
    const full = join(root, entry.name)
    if (entry.isDirectory()) {
      for (const [k, v] of await collectFiles(full, rel)) files.set(k, v)
    } else if (entry.isFile()) {
      files.set(rel, full)
    }
  }
  return files
}

async function serveDist() {
  const files = await collectFiles(DIST)
  const fallback = files.get('/index.html')
  const server = createServer((req, res) => {
    const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname
    const filePath = files.get(pathname === '/' ? '/index.html' : pathname) ?? fallback
    if (!filePath) {
      res.writeHead(404).end()
      return
    }
    res.setHeader('Content-Type', MIME.get(extname(filePath)) ?? 'application/octet-stream')
    createReadStream(filePath).pipe(res)
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  const address = server.address()
  return { server, url: `http://127.0.0.1:${address.port}` }
}

/** Verifies empty state, keyboard opening/closing, and phone/desktop layout for Version history (#281). */
export async function checkTimeline(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(5000)
  const button = (name) => page.getByRole('button', { name, exact: true })

  await page.addInitScript(() => localStorage.setItem('sruja:tips', 'put away'))
  await page.goto(url)
  await button('More').click()
  await page.getByText('Describe a system', { exact: true }).click()
  await page.locator('textarea[name="outline"]').fill(OUTLINE)
  await button('Show types and connections').press('Enter')
  await button('Draw it').press('Enter')

  const activeLabel = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label'))
  const dialog = page.getByRole('dialog', { name: 'Version history' })

  // 1. Cold load via pointer click on the More row: Escape restores focus to More.
  await button('More').click()
  await page.getByText('Version history', { exact: true }).click()
  await dialog.waitFor()
  await dialog.getByText("Current working copy", { exact: true }).waitFor()
  const text = await dialog.innerText()
  assert.match(text, /Current working copy/)
  assert.match(text, /This browser keeps named versions/)
  assert.match(text, /No earlier revisions are recorded yet/)

  await page.keyboard.press('Escape')
  assert.equal(await dialog.count(), 0)
  assert.equal(await activeLabel(), 'More', 'cold pointer open should return focus to More on Escape')

  // 2. Warm open via pointer click: Escape restores focus to More.
  await button('More').click()
  await page.getByText('Version history', { exact: true }).click()
  await dialog.waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await dialog.count(), 0)
  assert.equal(await activeLabel(), 'More', 'warm pointer open should return focus to More on Escape')

  // 3. Warm open via keyboard Enter: Escape restores focus to More.
  await button('More').focus()
  await page.keyboard.press('Enter')
  const timelineBtn = page.getByRole('button', { name: /Version history/ })
  await timelineBtn.focus()
  await page.keyboard.press('Enter')
  await dialog.waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await dialog.count(), 0)
  assert.equal(await activeLabel(), 'More', 'warm keyboard open should return focus to More on Escape')

  // Phone viewport check: dialog fits with no horizontal overflow.
  await page.setViewportSize({ width: 390, height: 844 })
  await button('More').click()
  await page.getByText('Version history', { exact: true }).click()
  await dialog.waitFor()
  const overflow = await dialog.evaluate((el) => {
    const body = el.querySelector('.dialog__body') ?? el
    return Math.max(0, body.scrollWidth - body.clientWidth)
  })
  assert.equal(overflow, 0, 'timeline dialog should not horizontally overflow on phone')
  await page.screenshot({ path: '/tmp/timeline-phone.png' })

  // The present is shown, so one button goes back to it, and it has the focus.
  assert.equal(await dialog.getByRole('button', { name: 'Return to present', exact: true }).count(), 0)
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Back to diagram')
  await page.keyboard.press('Enter')
  assert.equal(await dialog.count(), 0)

  await page.setViewportSize({ width: 1440, height: 900 })
  const openHistory = async () => {
    await button('More').click()
    await page.getByText('Version history', { exact: true }).click()
    await dialog.waitFor()
  }
  const block = page.locator('.react-flow__node').first()
  const id = await block.getAttribute('data-id')
  const rename = async name => {
    await block.click({ position: { x: 30, y: 12 } })
    await block.focus()
    await page.keyboard.press('F2')
    await page.locator('#rename-' + id).fill(name)
    await page.keyboard.press('Enter')
    await page.waitForFunction(value => localStorage.getItem('sruja').includes(value), name)
  }
  await rename('Original client')
  await openHistory()
  await dialog.getByText('Automatic save', { exact: true }).first().waitFor()
  const field = dialog.getByLabel('Version name')
  await field.fill('Before rollout')
  await button('Save version').click()
  await button('Compare from Before rollout').waitFor()
  await page.keyboard.press('Escape')
  await rename('Updated client')
  await page.reload()
  await block.waitFor()
  await openHistory()
  await button('Compare from Before rollout').click()
  await dialog.getByText('Original client → Updated client').waitFor()
  await page.screenshot({ path: '/tmp/version-history-desktop.png' })
  await button('Restore this version').click()
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await button('Restore this version').click()
  // Denying the backup must leave the live draft alone and allow a retry.
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args) {
      if (this.transaction.db.name !== 'sruja-local-versions') return put.apply(this, args)
      IDBObjectStore.prototype.put = put
      this.transaction.abort()
    }
  })
  await button('Confirm restore').click()
  await dialog.getByText(/Could not save a backup/).waitFor()
  assert.match(await block.innerText(), /Updated client/)
  const retryRefusedRestore = async () => {
    // The backup succeeded, but the library can still refuse its own separate write.
    await page.evaluate(() => {
      const write = Storage.prototype.setItem
      Storage.prototype.setItem = function (key, value) {
        if (key === 'sruja' && value.includes('Original client')) {
          Storage.prototype.setItem = write
          throw new DOMException('Full', 'QuotaExceededError')
        }
        return write.call(this, key, value)
      }
    })
    await button('Confirm restore').click()
    await dialog.getByText(/Could not save the restored drawing/).waitFor()
    assert.match(await block.innerText(), /Updated client/)
    assert.equal(await page.getByText(/Version restored locally/).count(), 0)
    assert.equal(await page.evaluate(() => localStorage.getItem('sruja').includes('Updated client')), true)
    const download = page.waitForEvent('download')
    await button('Download selected version').click()
    const file = await download
    assert.match(await readFile(await file.path(), 'utf8'), /Original client/)
    assert.equal(await dialog.locator('.dialog__body').evaluate(el => el.scrollWidth - el.clientWidth), 0)
    await button('Retry restore').click()
    await dialog.waitFor({ state: 'hidden' })
    assert.equal(await page.evaluate(() => localStorage.getItem('sruja').includes('Original client')), true)
  }
  await retryRefusedRestore()
  await block.getByText('Original client', { exact: true }).first().waitFor()
  await openHistory()
  await button('Compare from Before restore').waitFor()
  await page.keyboard.press('Escape')
  await button('Undo').click()
  await block.getByText('Updated client', { exact: true }).first().waitFor()
  await page.waitForFunction(() => localStorage.getItem('sruja').includes('Updated client'))
  await page.reload()
  await block.getByText('Updated client', { exact: true }).first().waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  await button('More').click()
  await page.getByText('Edit diagram', { exact: true }).click()
  await openHistory()
  await field.fill('Phone version')
  await button('Save version').click()
  await button('Compare from Phone version').waitFor()
  await button('Compare from Before rollout').click()
  await button('Restore this version').click()
  assert.equal(await dialog.locator('.dialog__body').evaluate(el => el.scrollWidth - el.clientWidth), 0)
  await page.screenshot({ path: '/tmp/version-history-phone.png' })
  await retryRefusedRestore()
  await block.getByText('Original client', { exact: true }).first().waitFor()
  await page.reload()
  await block.getByText('Original client', { exact: true }).first().waitFor()
  // Removing and undoing the system must recover its named history as well as the drawing.
  await page.setViewportSize({ width: 1440, height: 900 })
  const diagramId = await page.evaluate(() => JSON.parse(localStorage.getItem('sruja')).open)
  await page.locator('.palette .system-switcher__trigger').click()
  await page.getByRole('menuitem', { name: 'Delete system' }).click()
  await page.locator('#delete-system-name').fill('Described system')
  await page.getByRole('dialog').getByRole('button', { name: 'Delete system' }).click()
  await page.waitForFunction(id => !JSON.parse(localStorage.getItem('sruja')).diagrams.some(d => d.id === id), diagramId)
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z')
  await page.waitForFunction(id => JSON.parse(localStorage.getItem('sruja')).open === id, diagramId)
  await openHistory()
  await button('Compare from Phone version').waitFor()
  await page.close()
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { server, url } = await serveDist()
  const engine = { chromium, firefox, webkit }[process.env.SMOKE_BROWSER ?? 'chromium']
  const browser = await engine.launch()
  try {
    await checkTimeline(browser, url)
    console.log('smoke-timeline: passed')
  } finally {
    await browser.close()
    server.close()
  }
}
