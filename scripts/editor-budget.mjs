// Measure the cold editor through idle, including dynamic imports that index.html cannot list.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { chromium } from 'playwright'
import { preview } from 'vite'

const { maxEditorGzipBytes } = JSON.parse(readFileSync(new URL('./bundle-budget.json', import.meta.url)))
const outDir = process.argv[2] ?? 'dist'
// Also check the files exist, so folding one into the entry cannot silently bypass the request check.
const assets = readdirSync(join(outDir, 'assets'))
function deferredAsset(name, extension) {
  const files = assets.filter(file => file.startsWith(name + '-') && file.endsWith('.' + extension))
  assert.equal(files.length, 1, 'Expected a separate ' + name + ' ' + extension + ' file')
  return files[0]
}
const packs = deferredAsset('packs', 'js')
const catalog = deferredAsset('exampleCatalog', 'js')
// Firebase app and auth load together with confirmSignIn. Check this named chunk even when
// the SDK filenames change. The review and discussion chunks exist only in some builds. Marking
// what was read, the history it keeps and the drafts it names the account by come with the discussion sheet.
const accountFiles = [
  deferredAsset('confirmSignIn', 'js'),
  deferredAsset('MyLinks', 'js'),
  deferredAsset('WorkspaceDirectory', 'js'),
  ...assets.filter(file => /^(WaitingReviews|WaitingDiscussions|discussionDrafts|discussionHistory|markThreadsRead)-/.test(file)),
]
const deferred = [
  ...accountFiles,
  deferredAsset('CompareDialog', 'js'),
  deferredAsset('CompareDialog', 'css'),
  packs,
  catalog,
  deferredAsset('drawings', 'js'),
  deferredAsset('SystemOverview', 'js'),
  deferredAsset('SystemOverview', 'css'),
]
const server = await preview({
  build: { outDir },
  preview: { host: '127.0.0.1', port: 0 },
})
try {
  const url = server.resolvedUrls.local[0]
  const browser = await chromium.launch({ channel: process.env.BUDGET_BROWSER })
  try {
    const page = await browser.newPage({ locale: 'en-US' })
    page.setDefaultTimeout(15000)
    const requests = []
    await page.route('**/*', route => {
      const request = route.request()
      if (!request.url().startsWith(url)) return route.abort()
      if (['script', 'stylesheet'].includes(request.resourceType())) requests.push(request)
      return route.continue()
    })
    await page.goto(url)
    await page.locator('.react-flow__viewport').first().waitFor({ state: 'attached' })
    // Include the full timeout for idle callbacks, even on a busy runner.
    await page.waitForTimeout(5000)
    await page.waitForLoadState('networkidle')
    let total = 0
    for (const request of requests) {
      const response = await request.response()
      assert(response?.ok(), 'Failed to load ' + request.url())
      const bytes = gzipSync(await response.body()).length
      console.log(bytes, request.url().slice(url.length))
      total += bytes
    }
    for (const name of ['CustomBlocksSheet', 'ExportDialog', 'ImportSheet']) {
      assert(requests.some(request => request.url().includes('/' + name + '-')), 'Missing idle preload for ' + name)
    }
    const fetched = file => requests.some(request => new URL(request.url()).pathname.endsWith('/' + file))
    for (const file of deferred) {
      assert(!fetched(file), file + ' loaded on a blank canvas')
    }
    console.log('Cold editor JS + CSS through idle:', total, '/', maxEditorGzipBytes, 'gzip bytes')
    assert(total <= maxEditorGzipBytes, 'Editor exceeds its gzip budget by ' + (total - maxEditorGzipBytes) + ' bytes')

    await page.getByRole('button', { name: /^(Sruja — )?Library/ }).first().click()
    const examples = page.locator('.library__examples')
    await examples.locator('summary').waitFor()
    await page.waitForLoadState('networkidle')
    for (const file of accountFiles) {
      assert(!fetched(file), file + ' loaded when the signed-out Library opened')
    }
    assert(!fetched(catalog) && !fetched(packs), 'Library fetched the examples before the section opened')
    await examples.locator('summary').click()
    const aws = examples.getByRole('button', { name: /^Orders on AWS/ })
    await aws.waitFor()
    assert(fetched(catalog) && !fetched(packs), 'Listing examples should only load the catalog')
    await aws.click()
    await page.locator('.react-flow__node').first().waitFor()
    assert(fetched(packs), 'Opening a pack example should load its pack')
  } finally {
    await browser.close()
  }
} finally {
  await server.close()
}
