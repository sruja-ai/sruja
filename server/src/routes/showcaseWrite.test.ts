import { gunzipSync, gzipSync } from 'node:zlib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { publicCopyOf } from '../../../src/io/publicDiagram.ts'
import { PROOF_HEADER } from '../../../src/io/shareProtocol.ts'
import type { PublicDiagram } from '../../../src/io/publicDiagramFormat.ts'
import type { Model } from '../../../src/model/types.ts'
import { aFakeDb } from '../../test/shareDb.ts'
import { copyOf, edge, node } from '../card/fixtures.ts'
import { cardPacks } from '../card/packs.ts'
import type { Who } from '../http.ts'
import { renderShowcaseErrorPage, renderShowcaseInlineSvg, renderShowcasePage } from '../showcasePage.ts'
import {
  SHOWCASE_COLLECTIONS,
  SHOWCASE_DAILY_PUBLISH_LIMIT,
  SHOWCASE_SUBDOCS,
  createShowcaseStore,
  type ShowcasePublishLimits,
} from '../showcaseStore.ts'
import { answer, type Env } from '../service.ts'
import {
  SHOWCASE_CSP,
  createShowcasePageCache,
  createShowcaseReadBound,
  parseShowcaseModerators,
  type ShowcaseCardResult,
} from './showcase.ts'
import { SHOWCASE_MAX_PNG_BYTES, newShowcasePageId } from './showcaseWrite.ts'

const NOW = Date.UTC(2027, 0, 2, 12, 0, 0)
const APP_ORIGIN = 'https://app.sruja.ai'
const AUTHOR_UID = 'pub-author-1'
const OTHER_UID = 'pub-author-2'
const MOD_UID = 'pub-mod-1'

const makePng = (size = 16): Uint8Array<ArrayBuffer> => {
  const bytes = new Uint8Array(new ArrayBuffer(size))
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  return bytes
}
const BARE_PNG = makePng(12)

const googleUser = (uid: string, extra: Partial<Who> = {}): Who => ({
  uid,
  displayName: 'Ada Lovelace',
  email: `${uid}@example.org`,
  emailVerified: true,
  personalGoogle: true,
  authTime: NOW / 1000,
  signInProvider: 'google.com',
  ...extra,
})

const githubUser = (uid: string, extra: Partial<Who> = {}): Who => ({
  uid,
  displayName: 'Grace Hopper',
  email: `${uid}@example.org`,
  emailVerified: true,
  personalGithub: true,
  authTime: NOW / 1000,
  signInProvider: 'github.com',
  ...extra,
})

function makeWorld(options: {
  enabled?: boolean
  turnstile?: boolean
  limits?: ShowcasePublishLimits
  maxReads?: number
  drawCard?: (diagram: PublicDiagram, author: string) => Promise<ShowcaseCardResult>
  maxPerIp?: number
  withCodec?: boolean
} = {}) {
  const db = aFakeDb()
  const store = createShowcaseStore(db)
  const ipCounts = new Map<string, number>()
  const drawSpy = vi.fn(
    options.drawCard ?? (async () => ({ png: makePng(24), drawn: 'diagram' as const, peakRssBytes: 1024 })),
  )
  const cache = createShowcasePageCache(
    64,
    8 * 1024 * 1024,
    options.withCodec
      ? { compress: (html) => gzipSync(html), decompress: (bytes) => gunzipSync(bytes).toString('utf8') }
      : undefined,
  )
  const env: Env = {
    SHARES: { head: async () => null, get: async () => null, put: async () => {}, delete: async () => {} },
    ALLOWED_ORIGINS: APP_ORIGIN,
    TURNSTILE_SITE_KEY: options.turnstile ? 'site-key' : undefined,
    TURNSTILE_SECRET_KEY: options.turnstile ? 'secret-key' : undefined,
    UPLOADS: {
      async limit({ key }) {
        const next = (ipCounts.get(key) ?? 0) + 1
        ipCounts.set(key, next)
        return { success: next <= (options.maxPerIp ?? 20) }
      },
    },
    clientAddress: () => '198.51.100.42',
    SHOWCASE: {
      enabled: options.enabled ?? true,
      store,
      moderators: parseShowcaseModerators(MOD_UID),
      readBound: createShowcaseReadBound(options.maxReads ?? 32),
      pageCache: cache,
      limits: options.limits,
      drawCard: drawSpy,
      bareCardPng: () => BARE_PNG,
      renderPage: renderShowcasePage,
      renderInlineSvg: renderShowcaseInlineSvg,
      renderErrorPage: renderShowcaseErrorPage,
    },
  }

  const call = (
    path: string,
    init: {
      method?: string
      who?: Who | null
      headers?: Record<string, string>
      body?: unknown
      url?: string
      ip?: string
      at?: number
    } = {},
  ) => {
    const headers = new Headers(init.headers)
    if (init.who) headers.set('Authorization', `Bearer ${init.who.uid}`)
    const hasBody = init.body !== undefined
    const body = typeof init.body === 'string' ? init.body : hasBody ? JSON.stringify(init.body) : undefined
    if (hasBody && typeof init.body !== 'string' && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json')
    }
    const request = new Request(init.url ?? `https://share.internal${path}`, {
      method: init.method ?? 'GET',
      headers,
      body,
    })
    const reqEnv: Env = {
      ...env,
      clientAddress: () => init.ip ?? '198.51.100.42',
      verifyFirebase: async () => init.who ?? null,
    }
    return answer(request, reqEnv, () => init.at ?? NOW)
  }

  return { db, store, cache, drawSpy, ipCounts, call }
}

function mockTurnstile(allow: boolean) {
  const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    expect(String(input)).toContain('turnstile/v0/siteverify')
    return new Response(JSON.stringify({ success: allow }), { status: 200 })
  })
  return spy
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('newShowcasePageId', () => {
  it('generates unique 16-character lowercase alphanumeric ids', () => {
    const seen = new Set<string>()
    for (let i = 0; i < 100; i += 1) {
      const id = newShowcasePageId()
      expect(id).toMatch(/^[a-z0-9]{16}$/)
      seen.add(id)
    }
    expect(seen.size).toBe(100)
  })
})

describe('SHOWCASE off and OPTIONS headers', () => {
  it('returns 404 on every new route when SHOWCASE is off, including OPTIONS', async () => {
    const { call } = makeWorld({ enabled: false })
    const id = 'abcd1234efgh5678'
    const cases: [string, string][] = [
      ['POST', '/showcase/pages'],
      ['DELETE', `/showcase/pages/${id}`],
      ['GET', `/showcase/pages/${id}/copy`],
      ['POST', `/showcase/pages/${id}/opened`],
      ['POST', `/showcase/pages/${id}/report`],
      ['GET', '/me/showcase'],
      ['OPTIONS', '/showcase/pages'],
      ['OPTIONS', `/d/${id}`],
    ]
    for (const [method, path] of cases) {
      const res = await call(path, { method, who: googleUser(AUTHOR_UID), body: method === 'POST' ? {} : undefined })
      expect(res.status, `${method} ${path}`).toBe(404)
      expect(res.headers.get('Cache-Control')).toBe('no-store')
      expect(res.headers.get('X-Robots-Tag')).toBe('noindex')
    }
  })

  it('answers OPTIONS with security/no-store headers on public paths and CORS headers on API paths', async () => {
    const { call } = makeWorld()
    const pub = await call('/d/abcd1234efgh5678', { method: 'OPTIONS', headers: { Origin: APP_ORIGIN } })
    expect(pub.status).toBe(204)
    expect(pub.headers.get('Cache-Control')).toBe('no-store')
    expect(pub.headers.get('X-Robots-Tag')).toBe('noindex')
    expect(pub.headers.get('Content-Security-Policy')).toBe(SHOWCASE_CSP)
    expect(pub.headers.get('Access-Control-Allow-Origin')).toBeNull()

    const api = await call('/showcase/pages', { method: 'OPTIONS', headers: { Origin: APP_ORIGIN } })
    expect(api.status).toBe(204)
    expect(api.headers.get('Cache-Control')).toBe('no-store')
    expect(api.headers.get('X-Robots-Tag')).toBe('noindex')
    expect(api.headers.get('Access-Control-Allow-Origin')).toBe(APP_ORIGIN)
    expect(api.headers.get('Access-Control-Allow-Headers')).toContain(PROOF_HEADER)
  })
})

const publishBody = (diagram: PublicDiagram, creditName: string | undefined = 'Ada Lovelace', creditConfirmed: unknown = true) => ({
  diagram,
  creditConfirmed,
  ...(creditName !== undefined ? { creditName } : {}),
})

describe('publish, withdraw, copy, opened, and author list access table', () => {
  it('requires explicit credit confirmation and rejects unsafe credit names without inferring from email or token name', async () => {
    const { call, drawSpy } = makeWorld()
    const diagram = copyOf({ title: 'Credit Test' })

    // Raw diagram without wrapper / creditConfirmed is refused.
    expect((await call('/showcase/pages', { method: 'POST', who: googleUser(AUTHOR_UID), body: diagram })).status).toBe(400)
    // creditConfirmed: false refused.
    expect((await call('/showcase/pages', { method: 'POST', who: googleUser(AUTHOR_UID), body: publishBody(diagram, 'Ada', false) })).status).toBe(400)
    // Unsafe creditName refused cleanly with 400 (never silently stripped).
    const unsafe = await call('/showcase/pages', {
      method: 'POST',
      who: googleUser(AUTHOR_UID),
      body: publishBody(diagram, 'Ada\u202E\u0007 Lovelace'),
    })
    expect(unsafe.status).toBe(400)
    expect(await unsafe.json()).toMatchObject({ error: 'credit' })
    // Lone surrogate in creditName refused.
    expect((await call('/showcase/pages', { method: 'POST', who: googleUser(AUTHOR_UID), body: publishBody(diagram, 'Ada\uD800') })).status).toBe(400)
    // Unknown wrapper field refused.
    expect((await call('/showcase/pages', {
      method: 'POST',
      who: googleUser(AUTHOR_UID),
      body: { diagram, creditConfirmed: true, extraKey: 'nope' },
    })).status).toBe(400)
    expect(drawSpy).not.toHaveBeenCalled()

    // Explicit empty credit omits attribution and never falls back to displayName or email.
    const omitted = await call('/showcase/pages', {
      method: 'POST',
      who: googleUser(AUTHOR_UID, { displayName: 'Should Not Leak', email: 'secret@example.org' }),
      body: publishBody(diagram, ''),
    })
    expect(omitted.status).toBe(201)
    const omittedJson = (await omitted.json()) as { id: string; authorName: string }
    expect(omittedJson.authorName).toBe('')
    const omittedHtml = await (await call(`/d/${omittedJson.id}`)).text()
    expect(omittedHtml).not.toContain('Should Not Leak')
    expect(omittedHtml).not.toContain('secret@example.org')
    expect(omittedHtml).not.toContain('Shared by ')

    // Explicit alias freezes chosen credit into POST response, page, and GET /me/showcase.
    const aliased = await call('/showcase/pages', {
      method: 'POST',
      who: googleUser(AUTHOR_UID, { displayName: 'Real Name' }),
      body: publishBody(diagram, 'Public Alias'),
    })
    expect(aliased.status).toBe(201)
    const aliasedJson = (await aliased.json()) as { id: string; authorName: string }
    expect(aliasedJson.authorName).toBe('Public Alias')
    const listJson = (await (await call('/me/showcase', { who: googleUser(AUTHOR_UID) })).json()) as {
      pages: { id: string; authorName: string }[]
    }
    expect(listJson.pages.find((p) => p.id === aliasedJson.id)?.authorName).toBe('Public Alias')
    expect(listJson.pages.find((p) => p.id === omittedJson.id)?.authorName).toBe('')
  })

  it('enforces auth, freshness, Origin, and #1495 GitHub Turnstile requirement on publish', async () => {
    const { call, drawSpy } = makeWorld({ turnstile: true })
    const diagram = copyOf({ title: 'Orders Service' })

    // Anonymous refused.
    expect((await call('/showcase/pages', { method: 'POST', who: null, body: publishBody(diagram) })).status).toBe(401)
    // Stale sign-in refused.
    expect((await call('/showcase/pages', { method: 'POST', who: googleUser(AUTHOR_UID, { authTime: 0 }), body: publishBody(diagram) })).status).toBe(401)
    // Disallowed origin refused.
    expect((await call('/showcase/pages', { method: 'POST', who: googleUser(AUTHOR_UID), headers: { Origin: 'https://evil.example' }, body: publishBody(diagram) })).status).toBe(403)
    // Confirmed GitHub sign-in WITHOUT Turnstile refused per #1495 (unlike #1549 sealed links).
    const ghNoProof = await call('/showcase/pages', { method: 'POST', who: githubUser(AUTHOR_UID), body: publishBody(diagram, 'Grace Hopper') })
    expect(ghNoProof.status).toBe(403)
    expect(await ghNoProof.json()).toEqual({ error: 'proof' })
    expect(drawSpy).not.toHaveBeenCalled()

    // Confirmed GitHub sign-in WITH invalid Turnstile refused.
    const badFetch = mockTurnstile(false)
    const ghBadProof = await call('/showcase/pages', {
      method: 'POST',
      who: githubUser(AUTHOR_UID),
      headers: { [PROOF_HEADER]: 'bad-token' },
      body: publishBody(diagram, 'Grace Hopper'),
    })
    expect(ghBadProof.status).toBe(403)
    badFetch.mockRestore()

    // Confirmed GitHub sign-in WITH valid Turnstile succeeds.
    const okFetch = mockTurnstile(true)
    const ghOk = await call('/showcase/pages', {
      method: 'POST',
      who: githubUser(AUTHOR_UID),
      headers: { [PROOF_HEADER]: 'good-token' },
      body: publishBody(diagram, 'Grace Hopper'),
    })
    expect(ghOk.status).toBe(201)
    okFetch.mockRestore()

    // Google sign-in with fresh session succeeds WITHOUT Turnstile, even with spoofed Host.
    const googleOk = await call('/showcase/pages', {
      method: 'POST',
      who: googleUser(AUTHOR_UID),
      url: 'https://evil.example/showcase/pages',
      headers: { Host: 'evil.example', 'X-Forwarded-Host': 'evil.example' },
      body: publishBody(diagram, 'Ada Lovelace'),
    })
    expect(googleOk.status).toBe(201)
    expect(googleOk.headers.get('Cache-Control')).toBe('no-store')
    expect(googleOk.headers.get('X-Robots-Tag')).toBe('noindex')
    const created = (await googleOk.json()) as { id: string; url: string; cardUrl: string; authorName: string }
    expect(created.id).toMatch(/^[a-z0-9]{16}$/)
    expect(created.url).toBe(`https://sruja.ai/d/${created.id}`)
    expect(created.cardUrl).toBe(`https://sruja.ai/d/${created.id}/card.png`)
    expect(created.authorName).toBe('Ada Lovelace')
  })

  it('enforces suspension, daily publish limit, and max live pages atomically without drawing over limit', async () => {
    const { db, call, drawSpy } = makeWorld({ limits: { dailyPublishes: 2, livePages: 2 } })
    const diagram = copyOf({ title: 'Limit Test' })

    // Suspended author refused before drawCard runs.
    await db.collection(SHOWCASE_COLLECTIONS.accounts).doc(OTHER_UID).set({ suspended: true })
    const suspRes = await call('/showcase/pages', { method: 'POST', who: googleUser(OTHER_UID), body: publishBody(diagram) })
    expect(suspRes.status).toBe(403)
    expect(await suspRes.json()).toEqual({ error: 'suspended' })
    expect(drawSpy).not.toHaveBeenCalled()

    // Two concurrent publishes when daily limit is 1 allow exactly one consistent page.
    const oneLimit = makeWorld({ limits: { dailyPublishes: 1, livePages: 5 } })
    const [r1, r2] = await Promise.all([
      oneLimit.call('/showcase/pages', { method: 'POST', who: googleUser(AUTHOR_UID), body: publishBody(diagram) }),
      oneLimit.call('/showcase/pages', { method: 'POST', who: googleUser(AUTHOR_UID), body: publishBody(diagram) }),
    ])
    expect([r1.status, r2.status].sort()).toEqual([201, 429])
    const pagesSnap = await oneLimit.db.collection(SHOWCASE_COLLECTIONS.pages).get()
    expect(pagesSnap.docs).toHaveLength(1)
    const winnerId = pagesSnap.docs[0]!.id
    expect((await oneLimit.db.collection(`${SHOWCASE_COLLECTIONS.pages}/${winnerId}/${SHOWCASE_SUBDOCS.payload}`).doc(SHOWCASE_SUBDOCS.current).get()).exists).toBe(true)
    expect((await oneLimit.db.collection(`${SHOWCASE_COLLECTIONS.pages}/${winnerId}/${SHOWCASE_SUBDOCS.card}`).doc(SHOWCASE_SUBDOCS.current).get()).exists).toBe(true)

    // Next UTC day resets daily count, but livePages cap still holds.
    const res1 = await call('/showcase/pages', { method: 'POST', who: googleUser(AUTHOR_UID), body: publishBody(diagram) })
    const res2 = await call('/showcase/pages', { method: 'POST', who: googleUser(AUTHOR_UID), body: publishBody(diagram) })
    expect([res1.status, res2.status]).toEqual([201, 201])
    drawSpy.mockClear()
    const overDaily = await call('/showcase/pages', { method: 'POST', who: googleUser(AUTHOR_UID), body: publishBody(diagram) })
    expect(overDaily.status).toBe(429)
    expect(await overDaily.json()).toEqual({ error: 'daily-limit' })
    expect(drawSpy).not.toHaveBeenCalled()

    const nextDay = NOW + 24 * 60 * 60 * 1000
    const overLive = await call('/showcase/pages', { method: 'POST', who: googleUser(AUTHOR_UID), body: publishBody(diagram), at: nextDay })
    expect(overLive.status).toBe(429)
    expect(await overLive.json()).toEqual({ error: 'live-limit' })
    expect(SHOWCASE_DAILY_PUBLISH_LIMIT).toBe(10)

    // Withdrawing one live page frees a live slot on the next day.
    const id1 = ((await res1.json()) as { id: string }).id
    expect((await call(`/showcase/pages/${id1}`, { method: 'DELETE', who: googleUser(AUTHOR_UID), at: nextDay })).status).toBe(200)
    expect((await call('/showcase/pages', { method: 'POST', who: googleUser(AUTHOR_UID), body: publishBody(diagram), at: nextDay })).status).toBe(201)
  })

  it('withdraws only for the author, scrubs title/authorName, deletes payload/card atomically, evicts cache, and keeps reads atomic during withdraw', async () => {
    const { db, cache, call } = makeWorld()
    const pub = await call('/showcase/pages', { method: 'POST', who: googleUser(AUTHOR_UID), body: publishBody(copyOf({ title: 'Withdraw Me' }), 'Ada Lovelace') })
    const { id } = (await pub.json()) as { id: string }

    // Warm the cache and verify full read, copy, and opened.
    expect((await call(`/d/${id}`)).status).toBe(200)
    expect(cache.size).toBe(1)

    const copyRes = await call(`/showcase/pages/${id}/copy`)
    expect(copyRes.status).toBe(200)
    expect(copyRes.headers.get('Cache-Control')).toBe('no-store')
    expect(copyRes.headers.get('X-Robots-Tag')).toBe('noindex')
    const copyBody = (await copyRes.json()) as { diagram: PublicDiagram; source: Record<string, string> }
    expect(copyBody.source).toEqual({
      id,
      title: 'Withdraw Me',
      author: 'Ada Lovelace',
      url: `https://sruja.ai/d/${id}`,
      licence: 'CC-BY-4.0',
    })
    expect((await call(`/showcase/pages/${id}/copy`, { method: 'HEAD' })).status).toBe(200)

    // Concurrent opens increment sharded counters without locking the page doc.
    const opens = await Promise.all([
      call(`/showcase/pages/${id}/opened`, { method: 'POST' }),
      call(`/showcase/pages/${id}/opened`, { method: 'POST' }),
      call(`/showcase/pages/${id}/opened`, { method: 'POST' }),
    ])
    expect(opens.map((r) => r.status)).toEqual([200, 200, 200])
    const mine = (await (await call('/me/showcase', { who: googleUser(AUTHOR_UID) })).json()) as { pages: { id: string; opens: number }[] }
    expect(mine.pages.find((p) => p.id === id)?.opens).toBe(3)

    // Anonymous, other user, and moderator cannot withdraw someone else's live page.
    expect((await call(`/showcase/pages/${id}`, { method: 'DELETE', who: null })).status).toBe(401)
    expect((await call(`/showcase/pages/${id}`, { method: 'DELETE', who: googleUser(OTHER_UID) })).status).toBe(403)
    expect((await call(`/showcase/pages/${id}`, { method: 'DELETE', who: googleUser(MOD_UID) })).status).toBe(403)

    // Non-owner DELETE on a hidden page returns 404 (matching withdrawn and missing pages).
    expect((await call(`/showcase/pages/${id}/hide`, { method: 'POST', who: googleUser(MOD_UID) })).status).toBe(200)
    expect((await call(`/showcase/pages/${id}`, { method: 'DELETE', who: googleUser(OTHER_UID) })).status).toBe(404)
    expect((await call(`/showcase/pages/${id}/show`, { method: 'POST', who: googleUser(MOD_UID) })).status).toBe(200)

    // Read racing with withdraw gets either full page (with Orders API) or 404, never an empty diagram.
    const payloadPath = `${SHOWCASE_COLLECTIONS.pages}/${id}/${SHOWCASE_SUBDOCS.payload}/${SHOWCASE_SUBDOCS.current}`
    const readGate = db.holdReadsOf(payloadPath)
    const racingRead = call(`/d/${id}`)
    await Promise.resolve()
    await Promise.resolve()
    const withdrawRes = await call(`/showcase/pages/${id}`, { method: 'DELETE', who: googleUser(AUTHOR_UID) })
    expect(withdrawRes.status).toBe(200)
    expect(cache.size).toBe(0)
    readGate.release()
    const raced = await racingRead
    expect([200, 404]).toContain(raced.status)
    if (raced.status === 200) expect(await raced.text()).toContain('Orders API')

    // After withdraw: page, card, copy, and opened all return 404; sub-docs are gone; title/authorName scrubbed.
    expect((await call(`/d/${id}`)).status).toBe(404)
    expect((await call(`/d/${id}/card.png`)).status).toBe(404)
    expect((await call(`/showcase/pages/${id}/copy`)).status).toBe(404)
    expect((await call(`/showcase/pages/${id}/opened`, { method: 'POST' })).status).toBe(404)
    expect((await call(`/showcase/pages/${id}`, { method: 'DELETE', who: googleUser(OTHER_UID) })).status).toBe(404)
    expect((await call('/showcase/pages/0000000000000000', { method: 'DELETE', who: googleUser(OTHER_UID) })).status).toBe(404)
    expect((await db.collection(`${SHOWCASE_COLLECTIONS.pages}/${id}/${SHOWCASE_SUBDOCS.payload}`).doc(SHOWCASE_SUBDOCS.current).get()).exists).toBe(false)
    expect((await db.collection(`${SHOWCASE_COLLECTIONS.pages}/${id}/${SHOWCASE_SUBDOCS.card}`).doc(SHOWCASE_SUBDOCS.current).get()).exists).toBe(false)
    const scrubbed = (await db.collection(SHOWCASE_COLLECTIONS.pages).doc(id).get()).data?.()
    expect(scrubbed).toMatchObject({ state: 'withdrawn', ownerUid: AUTHOR_UID, title: '', authorName: '' })
  })

  it('lists only the author own pages on GET /me/showcase without payload bytes', async () => {
    const { call } = makeWorld()
    await call('/showcase/pages', { method: 'POST', who: googleUser(AUTHOR_UID), body: publishBody(copyOf({ title: 'First' }), 'Ada'), at: NOW })
    await call('/showcase/pages', { method: 'POST', who: googleUser(AUTHOR_UID), body: publishBody(copyOf({ title: 'Second' }), 'Ada Alias'), at: NOW + 1000 })
    await call('/showcase/pages', { method: 'POST', who: googleUser(OTHER_UID), body: publishBody(copyOf({ title: 'Other' }), 'Other'), at: NOW + 2000 })

    expect((await call('/me/showcase', { who: null })).status).toBe(401)
    expect((await call('/me/showcase', { who: googleUser(AUTHOR_UID, { authTime: 0 }) })).status).toBe(401)

    const res = await call('/me/showcase', { who: googleUser(AUTHOR_UID) })
    expect(res.status).toBe(200)
    expect(res.headers.get('X-Robots-Tag')).toBe('noindex')
    const body = (await res.json()) as { pages: { title: string; authorName: string; url: string; payload?: unknown }[] }
    expect(body.pages.map((p) => p.title)).toEqual(['Second', 'First'])
    expect(body.pages.map((p) => p.authorName)).toEqual(['Ada Alias', 'Ada'])
    expect(body.pages[0]?.payload).toBeUndefined()
    expect(body.pages[0]?.url).toMatch(/^https:\/\/sruja\.ai\/d\/[a-z0-9]{16}$/)
  })
})

describe('safety, PNG cap, reports, exclusion markers, and cache rotation', () => {
  it('falls back to bare PNG when drawCard exceeds 300 kB and sanitizes authorName and lone surrogates', async () => {
    const { call, db } = makeWorld({
      drawCard: async () => ({ png: makePng(SHOWCASE_MAX_PNG_BYTES + 1024), drawn: 'diagram', peakRssBytes: 1 }),
    })

    // Lone surrogate in title is rejected with 400.
    const badTitle = await call('/showcase/pages', {
      method: 'POST',
      who: googleUser(AUTHOR_UID),
      body: publishBody({ ...copyOf({ title: 'Clean' }), title: 'Bad \uD800 Title' }),
    })
    expect(badTitle.status).toBe(400)

    // Oversized card falls back to bare while keeping valid inline SVG and explicit credit.
    const ok = await call('/showcase/pages', {
      method: 'POST',
      who: googleUser(AUTHOR_UID),
      body: publishBody(copyOf({ title: 'Clean Title' }), 'Ada Lovelace'),
    })
    expect(ok.status).toBe(201)
    const body = (await ok.json()) as { id: string; authorName: string; stockCard: boolean; card: string }
    expect(body.authorName).toBe('Ada Lovelace')
    expect(body.stockCard).toBe(true)
    expect(body.card).toBe('bare')
    const cardRes = await call(`/d/${body.id}/card.png`)
    expect(new Uint8Array(await cardRes.arrayBuffer())).toEqual(BARE_PNG)

    // Even when card.png fell back to bare/stock, the public HTML page still shows the full inline diagram.
    const pageHtml = await (await call(`/d/${body.id}`)).text()
    expect(pageHtml).toContain('class="block"')
    expect(pageHtml).toContain('Orders API')

    // Even a directly seeded DB record with lone surrogates in title/authorName renders 200 without 503.
    const legacyId = 'legacy0000000001'
    await db.collection(SHOWCASE_COLLECTIONS.pages).doc(legacyId).set({
      ownerUid: AUTHOR_UID,
      title: 'Legacy\uD800Title',
      authorName: 'Bad\uDC00Author',
      licence: 'CC-BY-4.0',
      state: 'visible',
      stockCard: true,
      createdAt: new Date(NOW).toISOString(),
      updatedAt: new Date(NOW).toISOString(),
      opens: 0,
    })
    await db.collection(`${SHOWCASE_COLLECTIONS.pages}/${legacyId}/${SHOWCASE_SUBDOCS.payload}`).doc(SHOWCASE_SUBDOCS.current).set({
      text: JSON.stringify(copyOf({ title: 'Fallback' })),
    })
    const legacyRes = await call(`/d/${legacyId}`)
    expect(legacyRes.status).toBe(200)
    expect(await legacyRes.text()).toContain('LegacyTitle')
  })

  it('requires Turnstile and rate-limits anonymous reports with zero reporter identity and neutral unavailable refusals', async () => {
    const { db, call } = makeWorld({ turnstile: true, maxPerIp: 4 })
    const okFetch = mockTurnstile(true)
    const pub = await call('/showcase/pages', { method: 'POST', who: googleUser(AUTHOR_UID), body: publishBody(copyOf({ title: 'Reportable' })) })
    const { id } = (await pub.json()) as { id: string }

    // Missing proof refused even if signed in.
    expect((await call(`/showcase/pages/${id}/report`, { method: 'POST', who: googleUser(OTHER_UID), body: { reason: 'spam' } })).status).toBe(403)

    // Valid anonymous report succeeds and stores zero reporter identity/IP/email.
    const rep = await call(`/showcase/pages/${id}/report`, {
      method: 'POST',
      who: googleUser(OTHER_UID, { email: 'reporter@secret.example' }),
      ip: '203.0.113.77',
      headers: { [PROOF_HEADER]: 'valid-token' },
      body: { reason: 'spam', details: 'Unwanted promotion' },
    })
    expect(rep.status).toBe(201)
    const stored = (await db.collection(SHOWCASE_COLLECTIONS.reports).get()).docs.map((d) => d.data())
    expect(stored).toHaveLength(1)
    expect(Object.keys(stored[0]!).sort()).toEqual(['createdAt', 'details', 'reason', 'status', 'targetId', 'targetType'])
    expect(JSON.stringify(stored[0])).not.toContain('secret.example')
    expect(JSON.stringify(stored[0])).not.toContain('203.0.113.77')
    expect(JSON.stringify(stored[0])).not.toContain(OTHER_UID)

    // Withdrawn, hidden, suspended, and missing pages all return the exact same neutral refusal.
    await call(`/showcase/pages/${id}`, { method: 'DELETE', who: googleUser(AUTHOR_UID) })
    const neutralWithdrawn = await call(`/showcase/pages/${id}/report`, {
      method: 'POST',
      ip: '203.0.113.78',
      headers: { [PROOF_HEADER]: 'valid-token' },
      body: { reason: 'spam' },
    })
    const neutralMissing = await call('/showcase/pages/0000000000000000/report', {
      method: 'POST',
      ip: '203.0.113.79',
      headers: { [PROOF_HEADER]: 'valid-token' },
      body: { reason: 'spam' },
    })
    expect(neutralWithdrawn.status).toBe(404)
    expect(neutralMissing.status).toBe(404)
    expect(await neutralWithdrawn.json()).toEqual({ error: 'unavailable' })
    expect(await neutralMissing.json()).toEqual({ error: 'unavailable' })

    // Per-IP rate limit triggers after maxPerIp.
    for (let i = 0; i < 4; i += 1) {
      await call('/showcase/pages/0000000000000000/report', {
        method: 'POST',
        ip: '203.0.113.99',
        headers: { [PROOF_HEADER]: 'valid-token' },
        body: { reason: 'spam' },
      })
    }
    const limited = await call('/showcase/pages/0000000000000000/report', {
      method: 'POST',
      ip: '203.0.113.99',
      headers: { [PROOF_HEADER]: 'valid-token' },
      body: { reason: 'spam' },
    })
    expect(limited.status).toBe(429)
    okFetch.mockRestore()
  })

  it('keeps unique exclusion markers out of stored copy, card, HTML, copy JSON, and logs', async () => {
    const markers = {
      note: 'EXCL_NOTE_981a',
      nodeNotes: 'EXCL_NODE_NOTE_772b',
      edgeNotes: 'EXCL_EDGE_NOTE_663c',
      comment: 'EXCL_COMMENT_554d',
      decision: 'EXCL_DECISION_445e',
      unknownKey: 'EXCL_UNKNOWN_336f',
      hostileKey: 'EXCL_HOSTILE_227g',
    }
    const fullModel: Model = {
      version: 1,
      nodes: [
        { id: 'internal-secret-id', type: 'service', name: 'Orders API', props: {}, notes: markers.nodeNotes },
        { id: 'note-1', type: 'note', name: markers.note, props: {} },
      ],
      edges: [{ id: 'edge-secret', from: 'internal-secret-id', to: 'internal-secret-id', label: 'calls', props: {}, evidence: { '': { origin: 'inferred', actor: markers.edgeNotes, at: '2027-01-01T00:00:00Z' } } }],
      layout: { 'internal-secret-id': { x: 0, y: 0, w: 200, h: 80 }, 'note-1': { x: 250, y: 0, w: 120, h: 60 } },
      dismissed: [markers.decision],
      packs: [{ id: 'core', version: '1.0.0' }],
    }
    const built = publicCopyOf(fullModel, { title: 'Clean Export', licence: 'CC-BY-4.0' }, cardPacks)
    expect(built.ok).toBe(true)
    if (!built.ok) return

    const logs: string[] = []
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation((...args) => logs.push(JSON.stringify(args)))
    const errSpy = vi.spyOn(console, 'error').mockImplementation((...args) => logs.push(JSON.stringify(args)))
    try {
      const { db, call } = makeWorld()
      const hostile = await call('/showcase/pages', {
        method: 'POST',
        who: googleUser(AUTHOR_UID),
        body: publishBody({ ...built.diagram, [markers.hostileKey]: markers.unknownKey, comments: [markers.comment] } as PublicDiagram),
      })
      expect(hostile.status).toBe(400)
      const hostileBody = await hostile.text()
      for (const marker of Object.values(markers)) expect(hostileBody).not.toContain(marker)

      const pub = await call('/showcase/pages', { method: 'POST', who: googleUser(AUTHOR_UID), body: publishBody(built.diagram) })
      expect(pub.status).toBe(201)
      const { id } = (await pub.json()) as { id: string }

      const payloadDoc = await db.collection(`${SHOWCASE_COLLECTIONS.pages}/${id}/${SHOWCASE_SUBDOCS.payload}`).doc(SHOWCASE_SUBDOCS.current).get()
      const html = await (await call(`/d/${id}`)).text()
      const copyJson = await (await call(`/showcase/pages/${id}/copy`)).text()
      const all = JSON.stringify(payloadDoc.data?.()) + html + copyJson + logs.join('\n')
      for (const marker of Object.values(markers)) expect(all).not.toContain(marker)
      expect(all).not.toContain('internal-secret-id')
    } finally {
      warnSpy.mockRestore()
      errSpy.mockRestore()
    }
  })

  it('caches 24 rotating max-size pages well under 8 MiB when gzip codec is enabled', async () => {
    const { call, cache } = makeWorld({ withCodec: true, maxPerIp: 50, limits: { dailyPublishes: 50, livePages: 50 } })
    const nodes = Array.from({ length: 200 }, (_, i) => node(`n${i + 1}`, 'service', `Service ${i + 1}`, (i % 20) * 200, Math.floor(i / 20) * 120, 160, 60))
    const edges = Array.from({ length: 300 }, (_, i) =>
      edge(`e${i + 1}`, `n${(i % 200) + 1}`, `n${((i * 7 + 3) % 200) + 1}`, {
        routing: { waypoints: [{ x: (i * 13) % 4000, y: (i * 17) % 1200 }] },
      }),
    )
    const big = copyOf({ title: 'Max Size Diagram', nodes, edges })
    const ids: string[] = []
    for (let i = 0; i < 24; i += 1) {
      const res = await call('/showcase/pages', { method: 'POST', who: googleUser(AUTHOR_UID), body: publishBody({ ...big, title: `Max ${i}` }) })
      expect(res.status).toBe(201)
      ids.push(((await res.json()) as { id: string }).id)
    }
    for (const id of ids) expect((await call(`/d/${id}`)).status).toBe(200)
    expect(cache.size).toBe(24)
    expect(cache.bytes).toBeLessThan(2 * 1024 * 1024)
  })

  it('keeps older live pages visible on GET /me/showcase behind 205 withdrawn pages', async () => {
    const { db, call } = makeWorld()
    const liveId = 'livepage00000001'
    await db.collection(SHOWCASE_COLLECTIONS.pages).doc(liveId).set({
      ownerUid: AUTHOR_UID,
      authorName: 'Ada Lovelace',
      title: 'Old Live Page',
      licence: 'CC-BY-4.0',
      state: 'visible',
      createdAt: new Date(NOW - 10_000_000).toISOString(),
      updatedAt: new Date(NOW - 10_000_000).toISOString(),
      opens: 0,
    })
    for (let i = 0; i < 205; i += 1) {
      await db.collection(SHOWCASE_COLLECTIONS.pages).doc(`wd${String(i).padStart(14, '0')}`).set({
        ownerUid: AUTHOR_UID,
        authorName: 'Ada Lovelace',
        title: `Withdrawn ${i}`,
        licence: 'CC-BY-4.0',
        state: 'withdrawn',
        createdAt: new Date(NOW + i * 1000).toISOString(),
        updatedAt: new Date(NOW + i * 1000).toISOString(),
        withdrawnAt: new Date(NOW + i * 1000).toISOString(),
        opens: 0,
      })
    }
    const res = await call('/me/showcase', { who: googleUser(AUTHOR_UID) })
    expect(res.status).toBe(200)
    const body = (await res.json()) as { pages: { id: string; state: string; opens?: number }[] }
    expect(body.pages).toHaveLength(200)
    expect(body.pages[0]).toMatchObject({ id: liveId, state: 'visible' })
    // Withdrawn entries omit `opens` rather than implying 0 opens when counters exist.
    expect('opens' in body.pages[1]!).toBe(false)
  })

  it('uses sum() aggregation for live pages and skips counter reads for withdrawn pages in GET /me/showcase', async () => {
    const db = aFakeDb()
    const sumCalls: string[] = []
    const getCalls: string[] = []
    const trackedDb: typeof db = {
      ...db,
      collection(name) {
        const col = db.collection(name)
        return {
          ...col,
          get: async () => {
            if (name.endsWith('/counters')) getCalls.push(name)
            return col.get()
          },
          sum: async (field) => {
            sumCalls.push(name)
            return col.sum!(field)
          },
        }
      },
    }
    const store = createShowcaseStore(trackedDb)
    const liveId = 'sumlive000000001'
    const wdId = 'sumwith000000001'
    await db.collection(SHOWCASE_COLLECTIONS.pages).doc(liveId).set({
      ownerUid: AUTHOR_UID,
      authorName: 'Ada',
      title: 'Live',
      licence: 'CC-BY-4.0',
      state: 'visible',
      createdAt: new Date(NOW).toISOString(),
      updatedAt: new Date(NOW).toISOString(),
      opens: 0,
    })
    await db.collection(`${SHOWCASE_COLLECTIONS.pages}/${liveId}/${SHOWCASE_SUBDOCS.counters}`).doc('s0').set({ opens: 4 })
    await db.collection(`${SHOWCASE_COLLECTIONS.pages}/${liveId}/${SHOWCASE_SUBDOCS.counters}`).doc('s1').set({ opens: 3 })
    await db.collection(SHOWCASE_COLLECTIONS.pages).doc(wdId).set({
      ownerUid: AUTHOR_UID,
      authorName: '',
      title: '',
      licence: 'CC-BY-4.0',
      state: 'withdrawn',
      createdAt: new Date(NOW).toISOString(),
      updatedAt: new Date(NOW).toISOString(),
      withdrawnAt: new Date(NOW).toISOString(),
      opens: 2,
    })
    await db.collection(`${SHOWCASE_COLLECTIONS.pages}/${wdId}/${SHOWCASE_SUBDOCS.counters}`).doc('s0').set({ opens: 99 })

    const listed = await store.listAuthorPages(AUTHOR_UID)
    expect(getCalls).toEqual([])
    expect(sumCalls).toEqual([`${SHOWCASE_COLLECTIONS.pages}/${liveId}/${SHOWCASE_SUBDOCS.counters}`])
    expect(listed.find((p) => p.id === liveId)?.opens).toBe(7)
    expect(listed.find((p) => p.id === wdId)?.opens).toBe(2)
  })

  it('caps concurrent publishes per account to one draw, rate-limits attempts, and keeps /opened off readBound', async () => {
    let releaseDraw!: () => void
    const drawGate = new Promise<void>((resolve) => {
      releaseDraw = resolve
    })
    const { call, drawSpy } = makeWorld({
      maxReads: 1,
      maxPerIp: 2,
      drawCard: async () => {
        await drawGate
        return { png: makePng(24), drawn: 'diagram', peakRssBytes: 1 }
      },
    })
    const diagram = copyOf({ title: 'Flood Test' })
    const burst = Array.from({ length: 60 }, () => call('/showcase/pages', { method: 'POST', who: googleUser(AUTHOR_UID), body: publishBody(diagram) }))
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
    releaseDraw()
    const results = await Promise.all(burst)
    expect(results.filter((r) => r.status === 201)).toHaveLength(1)
    expect(results.filter((r) => r.status === 429)).toHaveLength(59)
    expect(drawSpy).toHaveBeenCalledTimes(1)

    // /opened is rate-limited per network address and does not touch readBound.
    const publishedId = ((await results.find((r) => r.status === 201)!.json()) as { id: string }).id
    expect((await call(`/showcase/pages/${publishedId}/opened`, { method: 'POST', ip: '203.0.113.55' })).status).toBe(200)
    expect((await call(`/showcase/pages/${publishedId}/opened`, { method: 'POST', ip: '203.0.113.55' })).status).toBe(200)
    expect((await call(`/showcase/pages/${publishedId}/opened`, { method: 'POST', ip: '203.0.113.55' })).status).toBe(429)
  })

  it('does not publish or increment daily count when the client disconnects mid-draw', async () => {
    const { db, call } = makeWorld({
      drawCard: async () => ({ png: makePng(24), drawn: 'bare', peakRssBytes: 0 }),
    })
    const controller = new AbortController()
    let abortOnDraw = true
    const world = makeWorld({
      drawCard: async () => {
        if (abortOnDraw) controller.abort()
        return { png: makePng(24), drawn: 'bare', peakRssBytes: 0 }
      },
    })
    const req = new Request('https://share.internal/showcase/pages', {
      method: 'POST',
      headers: { Authorization: `Bearer ${AUTHOR_UID}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(publishBody(copyOf({ title: 'Disconnected' }))),
      signal: controller.signal,
    })
    const env: Env = {
      SHARES: { head: async () => null, get: async () => null, put: async () => {}, delete: async () => {} },
      ALLOWED_ORIGINS: APP_ORIGIN,
      clientAddress: () => '198.51.100.1',
      verifyFirebase: async () => googleUser(AUTHOR_UID),
      SHOWCASE: {
        enabled: true,
        store: world.store,
        moderators: parseShowcaseModerators(MOD_UID),
        readBound: createShowcaseReadBound(8),
        drawCard: async () => {
          controller.abort()
          return { png: makePng(24), drawn: 'bare', peakRssBytes: 0 }
        },
        bareCardPng: () => BARE_PNG,
        renderPage: renderShowcasePage,
        renderInlineSvg: renderShowcaseInlineSvg,
        renderErrorPage: renderShowcaseErrorPage,
      },
    }
    const res = await answer(req, env, () => NOW)
    expect(res.status).toBe(499)
    expect((await world.db.collection(SHOWCASE_COLLECTIONS.pages).get()).docs).toHaveLength(0)
    expect((await world.db.collection(SHOWCASE_COLLECTIONS.accounts).doc(AUTHOR_UID).get()).exists).toBe(false)
    // Suppress unused local warnings.
    abortOnDraw = false
    expect(db).toBeDefined()
    expect(call).toBeDefined()
  })
})
