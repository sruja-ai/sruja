// Measure the cold editor through idle, including dynamic imports that index.html cannot list.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { chromium } from 'playwright'
import { preview } from 'vite'

const { maxEditorGzipBytes } = JSON.parse(readFileSync(new URL('./bundle-budget.json', import.meta.url)))
const server = await preview({
  build: { outDir: process.argv[2] ?? 'dist' },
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
    assert(!requests.some(request => request.url().includes('/WorkspaceDirectory-')), 'Workspace directory loaded before opening the Library')
    console.log('Cold editor JS + CSS through idle:', total, '/', maxEditorGzipBytes, 'gzip bytes')
    assert(total <= maxEditorGzipBytes, 'Editor exceeds its gzip budget by ' + (total - maxEditorGzipBytes) + ' bytes')
  } finally {
    await browser.close()
  }
} finally {
  await server.close()
}
