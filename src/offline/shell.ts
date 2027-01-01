import { syncOffline } from './background.ts'

// This entry is built separately from the DOM app. Its manifest contains only the editor's
// static outputs, never a URL captured while someone browses the site.
declare const __SHELL_VERSION__: string
declare const __SHELL_FILES__: readonly [string, string][]
type Lifetime = { waitUntil(work: Promise<unknown>): void }
type Worker = {
  registration: { scope: string }
  clients: { claim(): Promise<void> }
  addEventListener(type: 'install' | 'activate', listen: (event: Lifetime) => void): void
  addEventListener(type: 'sync', listen: (event: Lifetime & { tag: string }) => void): void
  addEventListener(type: 'fetch', listen: (event: { request: Request; respondWith(answer: Promise<Response>): void }) => void): void
}
const worker = globalThis as unknown as Worker
const scope = worker.registration.scope
const prefix = 'sruja-shell:' + scope + '::'
const name = prefix + __SHELL_VERSION__
const page = new URL('index.html', scope).href
const files = new Map(__SHELL_FILES__.map(([path, integrity]) => [new URL(path, scope).href, integrity]))

worker.addEventListener('install', event => {
  // Install one complete build atomically. A redirect, partial release or HTML fallback
  // for a missing chunk cannot silently replace the previous working editor.
  event.waitUntil(caches.open(name).then(cache => cache.addAll(
    [...files].map(([url, integrity]) => new Request(url, {
      credentials: 'omit', cache: 'reload', redirect: 'error', integrity,
    })),
  )))
})

worker.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== name) await caches.delete(key)
    }
    await worker.clients.claim()
  })())
})

async function cached(url: string) {
  return caches.match(url, { cacheName: name, ignoreVary: true }).catch(() => undefined)
}

async function navigation(request: Request) {
  // Read the online editor first. Even a navigation carrying a share link can only
  // read the fixed shell when offline. Nothing in the address is persisted.
  try {
    return await fetch(request)
  } catch (error) {
    const offline = await cached(page)
    if (offline) return offline
    throw error
  }
}

worker.addEventListener('fetch', event => {
  const request = event.request
  if (request.method !== 'GET' || request.headers.has('Authorization') || request.headers.has('Range')) return
  const url = new URL(request.url)
  if (request.mode === 'navigate') {
    url.search = ''
    url.hash = ''
    if (url.href === scope || url.href === page) event.respondWith(navigation(request))
  } else if (url.href !== page && files.has(url.href)) {
    event.respondWith(cached(url.href).then(response => response ?? fetch(request)))
  }
})

worker.addEventListener('sync', event => {
  if (event.tag === 'sruja-progress') event.waitUntil(syncOffline())
})
