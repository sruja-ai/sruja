import { describe, expect, it, vi } from 'vitest'
import { PROOF_HEADER, SEAL_PROOF, SEAL_START, SEAL_WAY } from '../../../src/io/shareProtocol.ts'
import type { PublicDiagram } from '../../../src/io/publicDiagramFormat.ts'
import { aFakeDb } from '../../test/shareDb.ts'
import { copyOf, node } from '../card/fixtures.ts'
import type { Who } from '../http.ts'
import { renderShowcaseErrorPage, renderShowcasePage } from '../showcasePage.ts'
import { SHOWCASE_COLLECTIONS, SHOWCASE_REPORTS_LIMIT, SHOWCASE_REPORT_DETAILS_MAX, SHOWCASE_SUBDOCS, createShowcaseStore, type ShowcaseStore } from '../showcaseStore.ts'
import { answer, type Env } from '../service.ts'
import { shareRecords } from '../shareRecords.ts'
import { SHOWCASE_CSP, createShowcasePageCache, createShowcaseReadBound, parseShowcaseModerators, parseShowcaseReadLimit } from './showcase.ts'

const NOW = Date.UTC(2027, 0, 2, 12, 0, 0)
const PAGE_ID = 'abcd1234efgh5678'
const PAGE_ID_2 = 'ijkl1234mnop5678'
const PAGE_ID_3 = 'qrst1234uvwx5678'
const PAGE_ID_OTHER = 'zzzz1234yyyy5678'
const MODERATOR_UID = 'mod-uid-1'
const AUTHOR_UID = 'author-uid-1'
const OTHER_UID = 'author-uid-2'
const READER_UID = 'reader-uid-1'
const APP_ORIGIN = 'https://app.sruja.ai'
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])

const user = (uid: string, extra: Partial<Who> = {}): Who => ({
  uid,
  email: `${uid}@example.org`,
  emailVerified: true,
  hd: 'example.org',
  authTime: NOW / 1000,
  signInProvider: 'google.com',
  ...extra,
})

function expectPublicHeaders(response: Response) {
  expect(response.headers.get('Cache-Control')).toBe('no-store')
  expect(response.headers.get('X-Robots-Tag')).toBe('noindex')
  const csp = response.headers.get('Content-Security-Policy')
  expect(csp).toBe(SHOWCASE_CSP)
  expect(csp).toContain("default-src 'none'")
  expect(csp).toContain('script-src https://cloud.umami.is')
  expect(csp).not.toMatch(/script-src[^;]*'self'/)
  expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/)
  expect(csp).not.toMatch(/script-src[^;]*'unsafe-eval'/)
  expect(csp).toContain('connect-src https://gateway.umami.is')
  expect(csp).toContain("base-uri 'none'")
  expect(csp).toContain("form-action 'none'")
  expect(csp).toContain("frame-ancestors 'none'")
  expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff')
}

async function seedPage(
  db: ReturnType<typeof aFakeDb>,
  id: string,
  options: {
    ownerUid?: string
    authorName?: string
    title?: string
    state?: 'visible' | 'hidden' | 'withdrawn'
    stockCard?: boolean
    diagram?: PublicDiagram
    png?: Uint8Array
    includePayload?: boolean
  } = {},
) {
  const diagram = options.diagram ?? copyOf({ title: options.title ?? 'Payments Platform' })
  await db.collection(SHOWCASE_COLLECTIONS.pages).doc(id).set({
    ownerUid: options.ownerUid ?? AUTHOR_UID,
    authorName: options.authorName ?? 'Ada Lovelace',
    title: options.title ?? diagram.title,
    licence: 'CC-BY-4.0',
    state: options.state ?? 'visible',
    ...(options.stockCard ? { stockCard: true } : {}),
    createdAt: new Date(NOW - 3600_000).toISOString(),
    updatedAt: new Date(NOW - 3600_000).toISOString(),
    opens: 0,
  })
  if (options.includePayload !== false && options.state !== 'withdrawn') {
    await db
      .collection(`${SHOWCASE_COLLECTIONS.pages}/${id}/${SHOWCASE_SUBDOCS.payload}`)
      .doc(SHOWCASE_SUBDOCS.current)
      .set({ text: JSON.stringify(diagram) })
  }
  if (options.state !== 'withdrawn') {
    await db
      .collection(`${SHOWCASE_COLLECTIONS.pages}/${id}/${SHOWCASE_SUBDOCS.card}`)
      .doc(SHOWCASE_SUBDOCS.current)
      .set({ png: options.png ?? PNG_BYTES })
  }
}

function makeWorld(options: { enabled?: boolean; maxReads?: number; store?: ShowcaseStore } = {}) {
  const db = aFakeDb()
  const store = options.store ?? createShowcaseStore(db)
  const bucket = new Map<string, { value: ArrayBuffer; customMetadata: Record<string, string> }>()
  const records = shareRecords(db, () => new Date(NOW))
  const env: Env = {
    RECORDS: records,
    SHARES: {
      put: async (key, value, opts) => {
        bucket.set(key, { value, customMetadata: opts?.customMetadata ?? {} })
      },
      head: async (key) => {
        const hit = bucket.get(key)
        return hit ? { customMetadata: hit.customMetadata } : null
      },
      get: async (key) => {
        const hit = bucket.get(key)
        return hit ? { arrayBuffer: async () => hit.value, customMetadata: hit.customMetadata } : null
      },
      delete: async (key) => {
        bucket.delete(key)
      },
    },
    ALLOWED_ORIGINS: APP_ORIGIN,
    clientAddress: () => '192.0.2.10',
    SHOWCASE: {
      enabled: options.enabled ?? true,
      store,
      moderators: parseShowcaseModerators(`${MODERATOR_UID}, second-mod`),
      readBound: createShowcaseReadBound(options.maxReads ?? 32),
      renderPage: renderShowcasePage,
      renderErrorPage: renderShowcaseErrorPage,
    },
  }

  const call = (path: string, init: { method?: string; who?: Who | null; headers?: Record<string, string>; body?: unknown; url?: string } = {}) => {
    const headers = new Headers(init.headers)
    if (init.who) headers.set('Authorization', `Bearer ${init.who.uid}`)
    const hasBody = init.body !== undefined
    const body =
      init.body instanceof Uint8Array || init.body instanceof ArrayBuffer || typeof init.body === 'string'
        ? init.body
        : hasBody
          ? JSON.stringify(init.body)
          : undefined
    if (hasBody && !(init.body instanceof Uint8Array) && !(init.body instanceof ArrayBuffer) && typeof init.body !== 'string' && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json')
    }
    const request = new Request(init.url ?? `https://share.internal${path}`, {
      method: init.method ?? 'GET',
      headers,
      body: body as BodyInit | undefined,
    })
    return answer(request, { ...env, verifyFirebase: async () => init.who ?? null }, () => NOW)
  }

  return { db, store, env, call, bucket }
}

describe('showcase configuration helpers', () => {
  it('parses moderator UIDs and concurrent read limits safely', () => {
    expect([...parseShowcaseModerators(' a, , b ,c ')]).toEqual(['a', 'b', 'c'])
    expect(parseShowcaseModerators(undefined).size).toBe(0)
    expect(parseShowcaseReadLimit('12')).toBe(12)
    expect(parseShowcaseReadLimit('0')).toBe(32)
    expect(parseShowcaseReadLimit('-5')).toBe(32)
    expect(parseShowcaseReadLimit('abc')).toBe(32)
  })
})

describe('SHOWCASE off by default', () => {
  it('answers every showcase and public route as 404 while disabled, keeping public headers on public paths', async () => {
    const { db, call } = makeWorld({ enabled: false })
    await seedPage(db, PAGE_ID)

    for (const path of [`/${PAGE_ID}`, `/${PAGE_ID}/card.png`]) {
      const response = await call(path)
      expect(response.status, path).toBe(404)
      expectPublicHeaders(response)
      expect(await response.json()).toEqual({ error: 'unknown' })
    }

    for (const [method, path] of [
      ['POST', `/showcase/pages/${PAGE_ID}/hide`],
      ['POST', `/showcase/pages/${PAGE_ID}/show`],
      ['POST', `/showcase/accounts/${AUTHOR_UID}/suspend`],
      ['POST', `/showcase/accounts/${AUTHOR_UID}/restore`],
      ['GET', '/me/moderation/reports'],
    ] as const) {
      const response = await call(path, { method, who: user(MODERATOR_UID) })
      expect(response.status, `${method} ${path}`).toBe(404)
      expect(await response.json()).toEqual({ error: 'unknown' })
    }
  })
})

describe('public showcase reads', () => {
  it('serves the inline SVG HTML page and stored PNG card with strict headers and plain links', async () => {
    const { db, call } = makeWorld()
    await seedPage(db, PAGE_ID, { title: 'Checkout Flow', authorName: 'Ada Lovelace' })

    const pageRes = await call(`/${PAGE_ID}`)
    expect(pageRes.status).toBe(200)
    expect(pageRes.headers.get('Content-Type')).toBe('text/html; charset=utf-8')
    expectPublicHeaders(pageRes)
    const html = await pageRes.text()
    expect(html).toContain('Checkout Flow')
    expect(html).toContain('Ada Lovelace')
    expect(html).toContain('Orders API')
    expect(html).toContain('<svg xmlns="http://www.w3.org/2000/svg"')
    expect(html).toContain('max-width: 100%')
    expect(html).toContain('height: auto')
    expect(html).toContain('user-select: all')
    expect(html).toContain(`https://sruja.ai/${PAGE_ID}`)
    expect(html).toContain(`https://sruja.ai/${PAGE_ID}/card.png`)
    expect(html).toContain(`https://app.sruja.ai/?p=${PAGE_ID}`)
    expect(html).toContain(`https://app.sruja.ai/report.html?id=${PAGE_ID}`)
    expect(html).toContain('https://sruja.ai/terms#public-pages')
    expect(html).toContain('https://x.com/intent/post?url=')
    expect(html).toContain('https://www.linkedin.com/sharing/share-offsite/?url=')
    expect(html).toContain('clip-p-' + PAGE_ID + '-n1')
    // Only the Umami counter script tag exists; zero inline script or same-origin script.
    const scriptStarts = html.toLowerCase().split('<script').slice(1)
    expect(scriptStarts).toHaveLength(1)
    expect(scriptStarts[0]).toContain('src="https://cloud.umami.is/script.js"')

    const cardRes = await call(`/${PAGE_ID}/card.png`)
    expect(cardRes.status).toBe(200)
    expect(cardRes.headers.get('Content-Type')).toBe('image/png')
    expectPublicHeaders(cardRes)
    expect(new Uint8Array(await cardRes.arrayBuffer())).toEqual(PNG_BYTES)
  })

  it('keeps the inline diagram when card.png used a fallback, and shows the stock drawing only when payload is unreadable', async () => {
    const { db, call } = makeWorld()
    await seedPage(db, PAGE_ID, { title: 'Stock Card Page', stockCard: true })
    await seedPage(db, PAGE_ID_2, { title: 'Corrupt Page' })
    await db
      .collection(`${SHOWCASE_COLLECTIONS.pages}/${PAGE_ID_2}/${SHOWCASE_SUBDOCS.payload}`)
      .doc(SHOWCASE_SUBDOCS.current)
      .set({ text: '{not valid json' })

    const fallbackCardPage = await call(`/${PAGE_ID}`)
    expect(fallbackCardPage.status).toBe(200)
    expectPublicHeaders(fallbackCardPage)
    const fallbackHtml = await fallbackCardPage.text()
    expect(fallbackHtml).toContain('Stock Card Page')
    expect(fallbackHtml).toContain('class="block"')

    const corruptPage = await call(`/${PAGE_ID_2}`)
    expect(corruptPage.status).toBe(200)
    expectPublicHeaders(corruptPage)
    const corruptHtml = await corruptPage.text()
    expect(corruptHtml).toContain('Corrupt Page')
    expect(corruptHtml).not.toContain('class="block"')
    expect(corruptHtml).toContain('viewBox="0 0 1200 630"')
  })

  it('keeps markup inert in title, author, block, group, and layer names', async () => {
    const { db, call } = makeWorld()
    const diagram = copyOf({
      title: '<script>alert(1)</script> & "Quoted"',
      layers: [{ id: 'l1', name: '<img src=x onerror=alert(2)>', order: 0, orientation: 'row' }],
      nodes: [
        { ...node('n1', 'group', '<svg onload=alert(3)>', 0, 0, 400, 200), props: { kind: 'zone' } },
        { ...node('n2', 'service', '<b>API</b>', 20, 40, 200, 80), parent: 'n1', layer: 'l1' },
      ],
    })
    await seedPage(db, PAGE_ID, {
      title: diagram.title,
      authorName: '"><script>alert(4)</script>',
      diagram,
    })

    const response = await call(`/${PAGE_ID}`)
    expect(response.status).toBe(200)
    expectPublicHeaders(response)
    const html = await response.text()
    expect(html).not.toContain('<script>alert(')
    expect(html).not.toContain('<img src=x')
    expect(html).not.toContain('<svg onload=')
    expect(html).not.toContain('<b>API</b>')
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(html).toContain('&lt;script&gt;alert(4)&lt;/script&gt;')
    expect(html).toContain('&lt;b&gt;API&lt;/b&gt;')
    expect(html).toContain('&lt;svg onload=alert(3)&gt;')
    expect(html).toContain('&lt;IMG SRC=X ONERROR=ALERT(2)&gt;')
  })

  it('ignores spoofed Host and forwarding headers and emits only https://sruja.ai and https://app.sruja.ai addresses', async () => {
    const { db, call } = makeWorld()
    await seedPage(db, PAGE_ID, { title: 'Spoof Check' })

    const response = await call(`/${PAGE_ID}`, {
      url: `http://evil.example:9999/${PAGE_ID}`,
      headers: {
        Host: 'evil.example:9999',
        'X-Forwarded-Host': 'attacker.example',
        'X-Forwarded-Proto': 'http',
        Forwarded: 'for=1.2.3.4;host=attacker.example;proto=http',
      },
    })
    expect(response.status).toBe(200)
    expectPublicHeaders(response)
    const html = await response.text()
    expect(html).not.toContain('evil.example')
    expect(html).not.toContain('attacker.example')
    expect(html).toContain(`content="https://sruja.ai/${PAGE_ID}"`)
    expect(html).toContain(`content="https://sruja.ai/${PAGE_ID}/card.png"`)
    expect(html).toContain(`href="https://sruja.ai/${PAGE_ID}"`)
  })

  it('supports HEAD on visible page, card, and 404 responses with identical headers and empty body', async () => {
    const { db, call } = makeWorld()
    await seedPage(db, PAGE_ID)

    const headPage = await call(`/${PAGE_ID}`, { method: 'HEAD' })
    expect(headPage.status).toBe(200)
    expect(headPage.headers.get('Content-Type')).toBe('text/html; charset=utf-8')
    expectPublicHeaders(headPage)
    expect(await headPage.text()).toBe('')

    const headCard = await call(`/${PAGE_ID}/card.png`, { method: 'HEAD' })
    expect(headCard.status).toBe(200)
    expect(headCard.headers.get('Content-Type')).toBe('image/png')
    expectPublicHeaders(headCard)
    expect(await headCard.text()).toBe('')

    const headMissing = await call('/0000000000000000', { method: 'HEAD' })
    expect(headMissing.status).toBe(404)
    expectPublicHeaders(headMissing)
    expect(await headMissing.text()).toBe('')
  })

  it('caches rendered HTML while still rechecking visibility/suspension on every request and bounding cache size', async () => {
    const db = aFakeDb()
    const store = createShowcaseStore(db)
    await seedPage(db, PAGE_ID, { ownerUid: AUTHOR_UID, title: 'Cached Page' })
    await seedPage(db, PAGE_ID_2, { ownerUid: AUTHOR_UID, title: 'Second Page' })
    await seedPage(db, PAGE_ID_3, { ownerUid: AUTHOR_UID, title: 'Third Page' })

    const renderSpy = vi.fn(renderShowcasePage)
    const cache = createShowcasePageCache(2)
    const env: Env = {
      SHARES: { head: async () => null, get: async () => null, put: async () => {}, delete: async () => {} },
      ALLOWED_ORIGINS: APP_ORIGIN,
      clientAddress: () => '192.0.2.10',
      SHOWCASE: {
        enabled: true,
        store,
        moderators: parseShowcaseModerators(MODERATOR_UID),
        readBound: createShowcaseReadBound(32),
        pageCache: cache,
        renderPage: renderSpy,
        renderErrorPage: renderShowcaseErrorPage,
      },
    }
    const call = (path: string, method = 'GET', who?: Who) =>
      answer(
        new Request(`https://share.internal${path}`, {
          method,
          headers: who ? { Authorization: `Bearer ${who.uid}` } : undefined,
        }),
        { ...env, verifyFirebase: async () => who ?? null },
        () => NOW,
      )

    // Twenty concurrent reads render the page once and serve the cached HTML to the rest.
    const burst = await Promise.all(Array.from({ length: 20 }, () => call(`/${PAGE_ID}`)))
    for (const response of burst) {
      expect(response.status).toBe(200)
      expectPublicHeaders(response)
      expect(await response.text()).toContain('Cached Page')
    }
    expect(renderSpy).toHaveBeenCalledTimes(1)

    // Payload change invalidates even when updatedAt does not change.
    const updated = copyOf({ title: 'Updated Payload' })
    await db
      .collection(`${SHOWCASE_COLLECTIONS.pages}/${PAGE_ID}/${SHOWCASE_SUBDOCS.payload}`)
      .doc(SHOWCASE_SUBDOCS.current)
      .set({ text: JSON.stringify(updated) })
    const afterEdit = await call(`/${PAGE_ID}`)
    expect(afterEdit.status).toBe(200)
    expect(await afterEdit.text()).toContain('Orders API')
    expect(renderSpy).toHaveBeenCalledTimes(2)

    // Cache stays bounded and evicts the oldest entry beyond capacity.
    await call(`/${PAGE_ID_2}`)
    expect(cache.size).toBe(2)
    await call(`/${PAGE_ID_3}`)
    expect(cache.size).toBe(2)

    // Hiding immediately returns 404 even when the page was cached.
    await seedPage(db, PAGE_ID, { ownerUid: AUTHOR_UID, title: 'Cached Again' })
    await call(`/${PAGE_ID}`)
    expect((await call(`/showcase/pages/${PAGE_ID}/hide`, 'POST', user(MODERATOR_UID))).status).toBe(200)
    expect((await call(`/${PAGE_ID}`)).status).toBe(404)

    // Suspending immediately returns 404 for cached pages without waiting for eviction.
    await call(`/${PAGE_ID_3}`)
    expect((await call(`/showcase/accounts/${AUTHOR_UID}/suspend`, 'POST', user(MODERATOR_UID))).status).toBe(200)
    expect((await call(`/${PAGE_ID_3}`)).status).toBe(404)
  })

  it('logs faultText when a store or render error returns 503 and does not cache the failure', async () => {
    const db = aFakeDb()
    const baseStore = createShowcaseStore(db)
    await seedPage(db, PAGE_ID)
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const failingStore: ShowcaseStore = {
      ...baseStore,
      readPublicPage: async () => {
        throw Object.assign(new Error('backend down'), { code: 14 })
      },
      hidePage: async () => {
        throw Object.assign(new Error('hide failed'), { code: 13 })
      },
    }
    const { call } = makeWorld({ store: failingStore })
    try {
      const res = await call(`/${PAGE_ID}`)
      expect(res.status).toBe(503)
      expect(res.headers.get('Retry-After')).toBe('5')
      expectPublicHeaders(res)
      expect(errorSpy).toHaveBeenCalledWith('showcase read failed', '14 backend down')

      const modRes = await call(`/showcase/pages/${PAGE_ID}/hide`, { method: 'POST', who: user(MODERATOR_UID) })
      expect(modRes.status).toBe(503)
      expect(errorSpy).toHaveBeenCalledWith('showcase page moderation failed', '13 hide failed')
    } finally {
      errorSpy.mockRestore()
    }
  })

  it('returns 404 with all three public headers for missing pages, wrong methods, hidden, withdrawn, and suspended pages', async () => {
    const { db, call } = makeWorld()
    await seedPage(db, PAGE_ID, { state: 'hidden' })
    await seedPage(db, PAGE_ID_2, { state: 'withdrawn' })
    await seedPage(db, PAGE_ID_3, { state: 'visible', ownerUid: OTHER_UID })
    await db.collection(SHOWCASE_COLLECTIONS.accounts).doc(OTHER_UID).set({ suspended: true, suspendedAt: new Date(NOW).toISOString() })

    for (const [method, path] of [
      ['GET', '/0000000000000000'],
      ['GET', '/0000000000000000/card.png'],
      ['POST', `/${PAGE_ID}`],
      ['DELETE', `/${PAGE_ID}/card.png`],
      ['GET', `/${PAGE_ID}`],
      ['GET', `/${PAGE_ID}/card.png`],
      ['GET', `/${PAGE_ID_2}`],
      ['GET', `/${PAGE_ID_2}/card.png`],
      ['GET', `/${PAGE_ID_3}`],
      ['GET', `/${PAGE_ID_3}/card.png`],
    ] as const) {
      const response = await call(path, { method })
      expect(response.status, `${method} ${path}`).toBe(404)
      expectPublicHeaders(response)
    }
  })
})

describe('moderation controls and reports', () => {
  it('refuses anonymous, stale, disallowed-origin, and non-moderator callers', async () => {
    const { db, call } = makeWorld()
    await seedPage(db, PAGE_ID)

    const endpoints: [string, string][] = [
      ['POST', `/showcase/pages/${PAGE_ID}/hide`],
      ['POST', `/showcase/pages/${PAGE_ID}/show`],
      ['POST', `/showcase/accounts/${AUTHOR_UID}/suspend`],
      ['POST', `/showcase/accounts/${AUTHOR_UID}/restore`],
      ['GET', '/me/moderation/reports'],
    ]

    for (const [method, path] of endpoints) {
      expect((await call(path, { method, who: null })).status, `anon ${path}`).toBe(401)
      expect((await call(path, { method, who: user(MODERATOR_UID, { authTime: 0 }) })).status, `stale ${path}`).toBe(401)
      expect((await call(path, { method, who: user(READER_UID) })).status, `non-mod ${path}`).toBe(403)
      if (method === 'POST') {
        expect((await call(path, { method, who: user(MODERATOR_UID), headers: { Origin: 'https://evil.example' } })).status, `origin ${path}`).toBe(403)
      }
    }
  })

  it('hides and restores a page, refuses to restore a withdrawn page, and writes no reported addresses to the moderation log', async () => {
    const { db, call } = makeWorld()
    await seedPage(db, PAGE_ID, { ownerUid: AUTHOR_UID, authorName: 'author@secret.example' })
    await seedPage(db, PAGE_ID_2, { ownerUid: AUTHOR_UID, state: 'withdrawn' })

    const hideRes = await call(`/showcase/pages/${PAGE_ID}/hide`, { method: 'POST', who: user(MODERATOR_UID) })
    expect(hideRes.status).toBe(200)
    expect(await hideRes.json()).toEqual({ id: PAGE_ID, state: 'hidden' })
    expect((await call(`/${PAGE_ID}`)).status).toBe(404)
    expect((await call(`/${PAGE_ID}/card.png`)).status).toBe(404)

    const showRes = await call(`/showcase/pages/${PAGE_ID}/show`, { method: 'POST', who: user(MODERATOR_UID) })
    expect(showRes.status).toBe(200)
    expect(await showRes.json()).toEqual({ id: PAGE_ID, state: 'visible' })
    expect((await call(`/${PAGE_ID}`)).status).toBe(200)
    expect((await call(`/${PAGE_ID}/card.png`)).status).toBe(200)

    const showWithdrawn = await call(`/showcase/pages/${PAGE_ID_2}/show`, { method: 'POST', who: user(MODERATOR_UID) })
    expect(showWithdrawn.status).toBe(409)
    const hideWithdrawn = await call(`/showcase/pages/${PAGE_ID_2}/hide`, { method: 'POST', who: user(MODERATOR_UID) })
    expect(hideWithdrawn.status).toBe(409)
    const hideMissing = await call('/showcase/pages/0000000000000000/hide', { method: 'POST', who: user(MODERATOR_UID) })
    expect(hideMissing.status).toBe(404)

    const logRows = (await db.collection(SHOWCASE_COLLECTIONS.moderationLog).get()).docs.map((doc) => doc.data())
    expect(logRows).toHaveLength(2)
    expect(logRows.map((row) => row.action).sort()).toEqual(['hide', 'show'])
    for (const row of logRows) {
      expect(JSON.stringify(row)).not.toContain('secret.example')
      expect(JSON.stringify(row)).not.toContain('@')
      expect(Object.keys(row).sort()).toEqual(['action', 'at', 'moderatorUid', 'targetId', 'targetKind'])
    }
  })

  it('suspends and restores an account without un-hiding individually hidden or withdrawn pages', async () => {
    const { db, call } = makeWorld()
    await db.collection(SHOWCASE_COLLECTIONS.accounts).doc(AUTHOR_UID).set({
      publishedToday: 3,
      termsAcceptedAt: '2027-01-01T00:00:00.000Z',
    })
    await seedPage(db, PAGE_ID, { ownerUid: AUTHOR_UID, state: 'visible' })
    await seedPage(db, PAGE_ID_2, { ownerUid: AUTHOR_UID, state: 'hidden' })
    await seedPage(db, PAGE_ID_3, { ownerUid: AUTHOR_UID, state: 'withdrawn' })
    await seedPage(db, PAGE_ID_OTHER, { ownerUid: OTHER_UID, state: 'visible' })

    const suspendRes = await call(`/showcase/accounts/${AUTHOR_UID}/suspend`, { method: 'POST', who: user(MODERATOR_UID) })
    expect(suspendRes.status).toBe(200)
    expect(await suspendRes.json()).toEqual({ uid: AUTHOR_UID, suspended: true, hiddenPages: 1 })
    expect((await db.collection(SHOWCASE_COLLECTIONS.accounts).doc(AUTHOR_UID).get()).data?.()).toMatchObject({
      suspended: true,
      publishedToday: 3,
      termsAcceptedAt: '2027-01-01T00:00:00.000Z',
    })
    expect((await call(`/${PAGE_ID}`)).status).toBe(404)
    expect((await call(`/${PAGE_ID}/card.png`)).status).toBe(404)
    expect((await call(`/${PAGE_ID_OTHER}`)).status).toBe(200)

    const restoreRes = await call(`/showcase/accounts/${AUTHOR_UID}/restore`, { method: 'POST', who: user(MODERATOR_UID) })
    expect(restoreRes.status).toBe(200)
    expect(await restoreRes.json()).toEqual({ uid: AUTHOR_UID, suspended: false, restoredPages: 1 })
    expect((await db.collection(SHOWCASE_COLLECTIONS.accounts).doc(AUTHOR_UID).get()).data?.()).toMatchObject({
      suspended: false,
      publishedToday: 3,
      termsAcceptedAt: '2027-01-01T00:00:00.000Z',
    })
    expect((await call(`/${PAGE_ID}`)).status).toBe(200)
    expect((await call(`/${PAGE_ID_2}`)).status).toBe(404)
    expect((await call(`/${PAGE_ID_3}`)).status).toBe(404)

    const logRows = (await db.collection(SHOWCASE_COLLECTIONS.moderationLog).get()).docs.map((doc) => doc.data())
    expect(logRows.map((row) => row.action).sort()).toEqual(['restore', 'suspend'])
    for (const row of logRows) {
      expect(row.targetKind).toBe('account')
      expect(row.targetId).toBe(AUTHOR_UID)
      expect(Object.keys(row).sort()).toEqual(['action', 'at', 'moderatorUid', 'targetId', 'targetKind'])
    }
  })

  it('lists open reports newest first and strips any unexpected reporter fields', async () => {
    const { db, call } = makeWorld()
    await db.collection(SHOWCASE_COLLECTIONS.reports).doc('r-old').set({
      targetId: PAGE_ID,
      targetType: 'page',
      reason: 'spam',
      details: 'Older report',
      createdAt: '2027-01-01T10:00:00.000Z',
      status: 'open',
      reporterEmail: 'leaked@example.org',
    })
    await db.collection(SHOWCASE_COLLECTIONS.reports).doc('r-new').set({
      targetId: PAGE_ID_2,
      targetType: 'review',
      reason: 'abuse',
      createdAt: '2027-01-02T10:00:00.000Z',
      status: 'open',
      ip: '198.51.100.1',
    })
    await db.collection(SHOWCASE_COLLECTIONS.reports).doc('r-closed').set({
      targetId: PAGE_ID_3,
      targetType: 'page',
      reason: 'other',
      createdAt: '2027-01-02T11:00:00.000Z',
      status: 'closed',
    })

    const res = await call('/me/moderation/reports', { who: user(MODERATOR_UID) })
    expect(res.status).toBe(200)
    const body = (await res.json()) as { reports: Record<string, unknown>[] }
    expect(body.reports.map((r) => r.id)).toEqual(['r-new', 'r-old'])
    expect(JSON.stringify(body)).not.toContain('leaked@example.org')
    expect(JSON.stringify(body)).not.toContain('198.51.100.1')
  })

  it('caps open reports to the newest 100 and truncates oversized details', async () => {
    const { db, call } = makeWorld()
    const total = SHOWCASE_REPORTS_LIMIT + 20
    for (let i = 0; i < total; i += 1) {
      const id = `r-${String(i).padStart(3, '0')}`
      await db.collection(SHOWCASE_COLLECTIONS.reports).doc(id).set({
        targetId: PAGE_ID,
        targetType: 'page',
        reason: 'spam',
        details: i === total - 1 ? 'x'.repeat(SHOWCASE_REPORT_DETAILS_MAX + 250) : 'short',
        createdAt: new Date(NOW + i * 1000).toISOString(),
        status: 'open',
      })
    }

    const res = await call('/me/moderation/reports', { who: user(MODERATOR_UID) })
    expect(res.status).toBe(200)
    const body = (await res.json()) as { reports: { id: string; details?: string }[] }
    expect(body.reports).toHaveLength(SHOWCASE_REPORTS_LIMIT)
    expect(body.reports[0]?.id).toBe(`r-${String(total - 1).padStart(3, '0')}`)
    expect(body.reports[0]?.details?.length).toBe(SHOWCASE_REPORT_DETAILS_MAX)
    expect(body.reports.at(-1)?.id).toBe(`r-${String(20).padStart(3, '0')}`)
  })
})

describe('public read bound isolation', () => {
  it('returns 503 with Retry-After and public headers past the bound while sealed uploads and team publishes succeed', async () => {
    const db = aFakeDb()
    const baseStore = createShowcaseStore(db)
    await seedPage(db, PAGE_ID)

    let releaseReads!: () => void
    const gate = new Promise<void>((resolve) => {
      releaseReads = resolve
    })
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const heldStore: ShowcaseStore = {
      ...baseStore,
      readPublicPage: async (id) => {
        await gate
        return baseStore.readPublicPage(id)
      },
      readPublicCard: async (id) => {
        await gate
        return baseStore.readPublicCard(id)
      },
    }

    const { call } = makeWorld({ maxReads: 1, store: heldStore })

    try {
      const inFlight = call(`/${PAGE_ID}`)
      // Wait a tick so the first read has acquired the slot.
      await Promise.resolve()

      const overPage = await call(`/${PAGE_ID}`)
      expect(overPage.status).toBe(503)
      expect(overPage.headers.get('Retry-After')).toBe('5')
      expectPublicHeaders(overPage)

      const overCard = await call(`/${PAGE_ID}/card.png`)
      expect(overCard.status).toBe(503)
      expect(overCard.headers.get('Retry-After')).toBe('5')
      expectPublicHeaders(overCard)

      // Sealed upload on the same instance succeeds while public reads are saturated.
      const sealedBytes = new Uint8Array(1 + SEAL_START + SEAL_PROOF + 8)
      sealedBytes[0] = SEAL_WAY
      const sealedRes = await call('/s/sealedshare00001', {
        method: 'PUT',
        who: user(AUTHOR_UID),
        headers: {
          'Content-Type': 'application/octet-stream',
          [PROOF_HEADER]: 'not-used-for-google',
          Origin: APP_ORIGIN,
        },
        body: sealedBytes,
      })
      expect(sealedRes.status).toBe(201)

      // Team publish on the same instance succeeds while public reads are saturated.
      const teamRes = await call('/s/teamlink00000001', {
        method: 'PUT',
        who: user(AUTHOR_UID),
        headers: { Origin: APP_ORIGIN },
        body: {
          title: 'Team Diagram',
          days: 30,
          audience: 'workspace',
          diagram: { version: 1, layout: {}, dismissed: [], packs: [], nodes: [{ id: 'a', name: 'API', type: 'service', props: {} }], edges: [] },
        },
      })
      expect(teamRes.status).toBe(201)

      expect(warnSpy).toHaveBeenCalled()
      releaseReads()
      expect((await inFlight).status).toBe(200)
      expect((await call(`/${PAGE_ID}`)).status).toBe(200)
    } finally {
      releaseReads()
      warnSpy.mockRestore()
    }
  })
})
