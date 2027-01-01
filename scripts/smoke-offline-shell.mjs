// Run after vite build. Use the emitted shell and real Chromium CacheStorage, with no account.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { preview } from 'vite'

const server = await preview({ configFile: false, base: '/editor/', preview: { host: '127.0.0.1', port: 0 } })
const browser = await chromium.launch()
try {
  const root = server.resolvedUrls.local[0]
  const context = await browser.newContext()
  await context.route(/^https:/, route => route.abort())
  const page = await context.newPage()
  page.setDefaultTimeout(12_000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(root)
  await page.getByRole('button', { name: 'Changes', exact: true }).first().waitFor()
  const files = await page.evaluate(async () => {
    await caches.open('sruja-shell:' + location.origin + '/other/::same-host')
    await caches.open('sruja-shell:' + new URL('.', location.href).href + '::old')
    const reg = await navigator.serviceWorker.register('./offline-sw.js')
    if (!reg.active) {
      const worker = reg.installing ?? reg.waiting
      await new Promise((resolve, reject) => worker.addEventListener('statechange', () => {
        if (worker.state === 'activated') resolve()
        if (worker.state === 'redundant') reject(new Error('Shell could not be installed.'))
      }))
    }
    const keys = await caches.keys()
    const active = keys.find(name => name.startsWith('sruja-shell:' + new URL('.', location.href).href + '::'))
    const cache = await caches.open(active)
    return { keys, urls: (await cache.keys()).map(key => key.url) }
  })
  assert.ok(files.keys.includes('sruja-shell:' + new URL('/other/', root) + '::same-host'))
  assert.ok(!files.keys.includes('sruja-shell:' + root + '::old'))
  assert.ok(files.urls.includes(root + 'index.html'))
  assert.ok(files.urls.some(url => url.endsWith('.js')))
  assert.ok(files.urls.includes(root + 'favicon.svg'))
  assert.ok(files.urls.every(url => url === root + 'index.html' || url === root + 'favicon.svg' ||
    (url.startsWith(root + 'assets/') && !url.includes('/player/') && !url.includes('?'))))

  await context.setOffline(true)
  await server.close()
  const offline = await context.newPage()
  await offline.goto(root + '?example=sruja&review=1')
  await offline.getByRole('button', { name: 'Changes', exact: true }).first().click()
  await offline.getByRole('button', { name: /^Current vs target/ }).first().click()
  await offline.getByRole('dialog', { name: 'Compare designs' }).waitFor()
  const probe = await offline.evaluate(async asset => {
    const reached = async (url, init) => fetch(url, init).then(() => true, () => false)
    return {
      plan: await reached('./plans/private'),
      auth: await reached(asset, { headers: { Authorization: 'Bearer example' } }),
      query: await reached(asset + '?private=yes'),
      navigation: !!await caches.match(location.href),
    }
  }, files.urls.find(url => url.endsWith('.js')))
  assert.deepEqual(probe, { plan: false, auth: false, query: false, navigation: false })
  assert.deepEqual(errors, [])
  console.log('Offline editor, scoped cleanup, and private request exclusions verified')
} finally {
  await browser.close()
  if (server.httpServer.listening) await server.close()
}
