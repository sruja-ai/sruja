import type { PublicDiagram } from '../../../src/io/publicDiagramFormat.ts'
import { EDIT_HEADER, PROOF_HEADER, VERSION_HEADER } from '../../../src/io/shareProtocol.ts'
import { KEPT_FROM_SHOWING, faultText, reply, signedIn, type Allowed, type Who } from '../http.ts'
import type { Env } from '../service.ts'
import { showcasePayloadDigest, type ShowcasePageRecord, type ShowcasePublishLimits, type ShowcaseStore } from '../showcaseStore.ts'
import { signInIsFresh } from './reader.ts'
import { answerShowcaseAction } from './showcaseWrite.ts'

/*
 * Public showcase pages (`GET /<id>`, `GET /<id>/card.png`), publishing and
 * feedback routes, and emergency moderation controls behind the `SHOWCASE`
 * switch. Kept free of Node-only imports because `service.ts` is type-checked
 * with the browser build.
 */

export const SHOWCASE_CSP =
  "default-src 'none'; script-src https://cloud.umami.is; style-src 'unsafe-inline'; img-src 'self'; connect-src https://gateway.umami.is; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"

/** Applied to every public page answer and public error response. */
export const SHOWCASE_HEADERS: Readonly<Record<string, string>> = {
  ...KEPT_FROM_SHOWING,
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex',
  'Content-Security-Policy': SHOWCASE_CSP,
}

export const DEFAULT_SHOWCASE_MAX_CONCURRENT_READS = 32
export const SHOWCASE_PAGE_CACHE_MAX_ENTRIES = 64
export const SHOWCASE_PAGE_CACHE_MAX_BYTES = 8 * 1024 * 1024
export const SHOWCASE_RETRY_AFTER_SECONDS = '5'

const SHOWCASE_API_METHODS = 'GET, POST, DELETE, OPTIONS'
const SHOWCASE_API_HEADERS = `Content-Type, Authorization, ${EDIT_HEADER}, ${PROOF_HEADER}, ${VERSION_HEADER}`
const PUBLIC_PAGE_ROUTE = /^\/([a-z0-9]{16})(\/card\.png)?$/
const MODERATE_PAGE_ROUTE = /^\/showcase\/pages\/([a-z0-9]{16})\/(hide|show)$/
const MODERATE_ACCOUNT_ROUTE = /^\/showcase\/accounts\/([A-Za-z0-9._:-]{1,128})\/(suspend|restore)$/
const REPORTS_ROUTE = '/me/moderation/reports'
const AUTHOR_LIST_ROUTE = '/me/showcase'

export type ShowcaseReadBound = {
  acquire(): boolean
  release(): void
  readonly active: number
  readonly max: number
}

export type ShowcasePageCache = {
  get(key: string): string | undefined
  set(key: string, html: string): void
  deleteByPageId(id: string): void
  readonly size: number
  readonly bytes: number
}

export type ShowcaseCardResult = {
  png: Uint8Array<ArrayBuffer>
  drawn: 'diagram' | 'stock' | 'bare'
  peakRssBytes: number
}

export type ShowcaseCacheCodec = {
  compress(html: string): Uint8Array
  decompress(bytes: Uint8Array): string
}

export type ShowcaseConfig = {
  enabled: boolean
  store: ShowcaseStore
  moderators: ReadonlySet<string>
  readBound: ShowcaseReadBound
  pageCache?: ShowcasePageCache
  cacheCodec?: ShowcaseCacheCodec
  limits?: ShowcasePublishLimits
  drawCard?: (diagram: PublicDiagram, authorName: string, options?: { signal?: AbortSignal }) => Promise<ShowcaseCardResult>
  bareCardPng?: () => Uint8Array<ArrayBuffer>
  renderPage(page: ShowcasePageRecord, payloadText: string | null, preRenderedSvg?: string | null): string
  renderInlineSvg?: (diagram: PublicDiagram, authorName: string, id: string) => string | null
  renderErrorPage(title: string, message: string): string
}

const utf8Encoder = new TextEncoder()
const utf8Decoder = new TextDecoder()

export function showcaseCacheKey(page: ShowcasePageRecord, payloadText: string | null, inlineSvg?: string | null): string {
  return JSON.stringify([
    page.id,
    page.updatedAt,
    page.title,
    page.authorName,
    page.licence,
    page.stockCard === true,
    showcasePayloadDigest(payloadText),
    showcasePayloadDigest(inlineSvg ?? null),
  ])
}

/** Bounded LRU cache storing UTF-8 (or compressed) bytes so rotating large pages do not thrash cache memory. */
export function createShowcasePageCache(
  maxEntries: number = SHOWCASE_PAGE_CACHE_MAX_ENTRIES,
  maxBytes: number = SHOWCASE_PAGE_CACHE_MAX_BYTES,
  codec?: ShowcaseCacheCodec,
): ShowcasePageCache {
  const entries = new Map<string, { payload: Uint8Array; bytes: number; pageId: string }>()
  let totalBytes = 0
  return {
    get(key) {
      const hit = entries.get(key)
      if (!hit) return undefined
      entries.delete(key)
      entries.set(key, hit)
      return codec ? codec.decompress(hit.payload) : utf8Decoder.decode(hit.payload)
    },
    set(key, html) {
      const payload = codec ? codec.compress(html) : utf8Encoder.encode(html)
      const bytes = payload.byteLength
      if (bytes > maxBytes || maxEntries <= 0) return
      const existing = entries.get(key)
      if (existing) {
        totalBytes -= existing.bytes
        entries.delete(key)
      }
      while (entries.size >= maxEntries || totalBytes + bytes > maxBytes) {
        const oldest = entries.keys().next().value
        if (oldest === undefined) break
        const removed = entries.get(oldest)
        if (removed) totalBytes -= removed.bytes
        entries.delete(oldest)
      }
      let pageId = ''
      try {
        const parsed = JSON.parse(key) as unknown
        if (Array.isArray(parsed) && typeof parsed[0] === 'string') pageId = parsed[0]
      } catch {
        // Key always originates from showcaseCacheKey; leave pageId empty otherwise.
      }
      entries.set(key, { payload, bytes, pageId })
      totalBytes += bytes
    },
    deleteByPageId(id) {
      for (const [key, entry] of entries) {
        if (entry.pageId === id) {
          totalBytes -= entry.bytes
          entries.delete(key)
        }
      }
    },
    get size() {
      return entries.size
    },
    get bytes() {
      return totalBytes
    },
  }
}

const defaultCaches = new WeakMap<ShowcaseConfig, ShowcasePageCache>()
function pageCacheFor(showcase: ShowcaseConfig): ShowcasePageCache {
  if (showcase.pageCache) return showcase.pageCache
  const existing = defaultCaches.get(showcase)
  if (existing) return existing
  const created = createShowcasePageCache(SHOWCASE_PAGE_CACHE_MAX_ENTRIES, SHOWCASE_PAGE_CACHE_MAX_BYTES, showcase.cacheCodec)
  defaultCaches.set(showcase, created)
  return created
}

/** Parses a comma-separated list of moderator Firebase UIDs. */
export function parseShowcaseModerators(raw: string | undefined): Set<string> {
  const result = new Set<string>()
  if (!raw) return result
  for (const part of raw.split(',')) {
    const uid = part.trim()
    if (uid !== '') result.add(uid)
  }
  return result
}

/** Parses the per-instance concurrent public read limit, falling back to the default for invalid values. */
export function parseShowcaseReadLimit(raw: string | undefined): number {
  if (!raw) return DEFAULT_SHOWCASE_MAX_CONCURRENT_READS
  const parsed = Number(raw)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : DEFAULT_SHOWCASE_MAX_CONCURRENT_READS
}

/** Per-instance concurrency bound for public showcase reads so bursts never starve private sharing. */
export function createShowcaseReadBound(max: number = DEFAULT_SHOWCASE_MAX_CONCURRENT_READS): ShowcaseReadBound {
  const limit = Number.isInteger(max) && max > 0 ? max : DEFAULT_SHOWCASE_MAX_CONCURRENT_READS
  let active = 0
  return {
    acquire() {
      if (active >= limit) return false
      active += 1
      return true
    },
    release() {
      if (active > 0) active -= 1
    },
    get active() {
      return active
    },
    get max() {
      return limit
    },
  }
}

export function isShowcasePublicPath(pathname: string): boolean {
  return PUBLIC_PAGE_ROUTE.test(pathname)
}

export function isShowcasePath(pathname: string): boolean {
  return (
    PUBLIC_PAGE_ROUTE.test(pathname) ||
    pathname === REPORTS_ROUTE ||
    pathname === AUTHOR_LIST_ROUTE ||
    pathname.startsWith('/showcase/')
  )
}

function publicJson(status: number, body: Record<string, unknown>, extra: Record<string, string> = {}, headOnly = false): Response {
  return new Response(headOnly ? null : JSON.stringify(body), {
    status,
    headers: { ...SHOWCASE_HEADERS, 'Content-Type': 'application/json', ...extra },
  })
}

function publicHtml(status: number, html: string, extra: Record<string, string> = {}, headOnly = false): Response {
  return new Response(headOnly ? null : html, {
    status,
    headers: { ...SHOWCASE_HEADERS, 'Content-Type': 'text/html; charset=utf-8', ...extra },
  })
}

function publicPng(bytes: Uint8Array<ArrayBuffer>, headOnly = false): Response {
  return new Response(headOnly ? null : bytes, {
    status: 200,
    headers: { ...SHOWCASE_HEADERS, 'Content-Type': 'image/png' },
  })
}

async function requireModerator(request: Request, env: Env, allowed: Allowed, moderators: ReadonlySet<string>, now: number): Promise<Who | Response> {
  const auth = await signedIn(request, env)
  if (auth === null || auth === 'refused' || auth.needsSession || !signInIsFresh(auth, now)) {
    return reply(401, allowed, { error: 'word' })
  }
  if (!moderators.has(auth.uid)) {
    return reply(403, allowed, { error: 'word' })
  }
  return auth
}

/** Handles showcase public read and moderation routes. Returns null when `pathname` is not a showcase route. */
export async function answerShowcase(request: Request, env: Env, allowed: Allowed, now: number, pathname: string): Promise<Response | null> {
  if (!isShowcasePath(pathname)) return null

  const showcase = env.SHOWCASE
  const isPublic = isShowcasePublicPath(pathname)

  // While SHOWCASE is off, every showcase route answers as an address that does not exist.
  if (!showcase || !showcase.enabled) {
    return isPublic ? publicJson(404, { error: 'unknown' }) : reply(404, allowed, { error: 'unknown' }, { 'X-Robots-Tag': 'noindex' })
  }

  if (request.method === 'OPTIONS') {
    if (isPublic) return new Response(null, { status: 204, headers: { ...SHOWCASE_HEADERS } })
    const headers: Record<string, string> = {
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex',
      ...(allowed
        ? {
            'Access-Control-Allow-Methods': SHOWCASE_API_METHODS,
            'Access-Control-Allow-Headers': SHOWCASE_API_HEADERS,
            'Access-Control-Max-Age': '86400',
          }
        : {}),
    }
    return reply(204, allowed, undefined, headers)
  }

  const publicMatch = PUBLIC_PAGE_ROUTE.exec(pathname)
  if (publicMatch) {
    const id = publicMatch[1]!
    const wantsCard = publicMatch[2] === '/card.png'
    const headOnly = request.method === 'HEAD'
    if (request.method !== 'GET' && !headOnly) {
      return wantsCard
        ? publicJson(404, { error: 'unknown' })
        : publicHtml(404, showcase.renderErrorPage('Page not found', 'This public page could not be found.'))
    }
    if (!showcase.readBound.acquire()) {
      console.warn('showcase read bound reached', { active: showcase.readBound.active, max: showcase.readBound.max })
      const retry = { 'Retry-After': SHOWCASE_RETRY_AFTER_SECONDS }
      return wantsCard
        ? publicJson(503, { error: 'busy' }, retry, headOnly)
        : publicHtml(503, showcase.renderErrorPage('Busy right now', 'Too many people are viewing public pages right now. Please try again shortly.'), retry, headOnly)
    }
    try {
      if (wantsCard) {
        const png = await showcase.store.readPublicCard(id)
        if (!png) return publicJson(404, { error: 'none' }, {}, headOnly)
        return publicPng(png, headOnly)
      }
      // Always check page visibility and account suspension before reading any cached HTML.
      const found = await showcase.store.readPublicPage(id)
      if (!found) {
        return publicHtml(404, showcase.renderErrorPage('Page not found', 'This public page is not available.'), {}, headOnly)
      }
      const cache = pageCacheFor(showcase)
      const cacheKey = showcaseCacheKey(found.page, found.payloadText, found.inlineSvg)
      let html = cache.get(cacheKey)
      if (html === undefined) {
        html = showcase.renderPage(found.page, found.payloadText, found.inlineSvg)
        cache.set(cacheKey, html)
      }
      return publicHtml(200, html, {}, headOnly)
    } catch (error) {
      console.error('showcase read failed', faultText(error))
      return wantsCard
        ? publicJson(503, { error: 'unknown' }, { 'Retry-After': SHOWCASE_RETRY_AFTER_SECONDS }, headOnly)
        : publicHtml(
            503,
            showcase.renderErrorPage('Unavailable', 'This public page could not be loaded right now.'),
            { 'Retry-After': SHOWCASE_RETRY_AFTER_SECONDS },
            headOnly,
          )
    } finally {
      showcase.readBound.release()
    }
  }

  const cache = pageCacheFor(showcase)
  const actionResponse = await answerShowcaseAction(
    request,
    env,
    allowed,
    now,
    pathname,
    showcase,
    (id) => cache.deleteByPageId(id),
    (label, error) => console.error(label, faultText(error)),
  )
  if (actionResponse !== null) return actionResponse

  if (pathname === REPORTS_ROUTE) {
    if (request.method !== 'GET') return reply(404, allowed, { error: 'unknown' }, { 'X-Robots-Tag': 'noindex' })
    const mod = await requireModerator(request, env, allowed, showcase.moderators, now)
    if (mod instanceof Response) return mod
    try {
      const reports = await showcase.store.openReports()
      return reply(200, allowed, { reports }, { 'X-Robots-Tag': 'noindex' })
    } catch (error) {
      console.error('showcase moderation reports failed', faultText(error))
      return reply(503, allowed, { error: 'unknown' }, { 'X-Robots-Tag': 'noindex' })
    }
  }

  const pageModMatch = MODERATE_PAGE_ROUTE.exec(pathname)
  if (pageModMatch) {
    if (request.method !== 'POST') return reply(404, allowed, { error: 'unknown' }, { 'X-Robots-Tag': 'noindex' })
    if (request.headers.has('Origin') && !allowed) return reply(403, null, { error: 'origin' }, { 'X-Robots-Tag': 'noindex' })
    const mod = await requireModerator(request, env, allowed, showcase.moderators, now)
    if (mod instanceof Response) return mod
    const id = pageModMatch[1]!
    const action = pageModMatch[2]! as 'hide' | 'show'
    const at = new Date(now).toISOString()
    try {
      const outcome = action === 'hide'
        ? await showcase.store.hidePage(id, mod.uid, at)
        : await showcase.store.showPage(id, mod.uid, at)
      if (!outcome.ok) {
        if (outcome.reason === 'missing') return reply(404, allowed, { error: 'none' }, { 'X-Robots-Tag': 'noindex' })
        return reply(409, allowed, { error: outcome.reason }, { 'X-Robots-Tag': 'noindex' })
      }
      if (action === 'hide') cache.deleteByPageId(id)
      return reply(200, allowed, { id, state: outcome.state }, { 'X-Robots-Tag': 'noindex' })
    } catch (error) {
      console.error('showcase page moderation failed', faultText(error))
      return reply(503, allowed, { error: 'unknown' }, { 'X-Robots-Tag': 'noindex' })
    }
  }

  const accountModMatch = MODERATE_ACCOUNT_ROUTE.exec(pathname)
  if (accountModMatch) {
    if (request.method !== 'POST') return reply(404, allowed, { error: 'unknown' }, { 'X-Robots-Tag': 'noindex' })
    if (request.headers.has('Origin') && !allowed) return reply(403, null, { error: 'origin' }, { 'X-Robots-Tag': 'noindex' })
    const mod = await requireModerator(request, env, allowed, showcase.moderators, now)
    if (mod instanceof Response) return mod
    const uid = accountModMatch[1]!
    const action = accountModMatch[2]! as 'suspend' | 'restore'
    const at = new Date(now).toISOString()
    try {
      if (action === 'suspend') {
        const result = await showcase.store.suspendAccount(uid, mod.uid, at)
        return reply(200, allowed, { uid, suspended: true, hiddenPages: result.hiddenPages }, { 'X-Robots-Tag': 'noindex' })
      }
      const result = await showcase.store.restoreAccount(uid, mod.uid, at)
      return reply(200, allowed, { uid, suspended: false, restoredPages: result.restoredPages }, { 'X-Robots-Tag': 'noindex' })
    } catch (error) {
      console.error('showcase account moderation failed', faultText(error))
      return reply(503, allowed, { error: 'unknown' }, { 'X-Robots-Tag': 'noindex' })
    }
  }

  return reply(404, allowed, { error: 'unknown' }, { 'X-Robots-Tag': 'noindex' })
}
