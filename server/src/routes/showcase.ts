import type { PublicDiagram } from '../../../src/io/publicDiagramFormat.ts'
import { EDIT_HEADER, PROOF_HEADER, VERSION_HEADER } from '../../../src/io/shareProtocol.ts'
import { KEPT_FROM_SHOWING, faultText, reply, signedIn, type Allowed, type Who } from '../http.ts'
import type { Env } from '../service.ts'
import type { ShowcasePageRecord, ShowcasePublishLimits, ShowcaseStore } from '../showcaseStore.ts'
import { signInIsFresh } from './reader.ts'
import {
  SHOWCASE_PAGE_CACHE_MAX_BYTES,
  SHOWCASE_PAGE_CACHE_MAX_ENTRIES,
  createShowcasePageCache,
  showcaseCacheKey,
  type ShowcaseCacheCodec,
  type ShowcasePageCache,
  type ShowcaseReadBound,
} from './showcaseCache.ts'
import { answerShowcaseAction } from './showcaseWrite.ts'

export * from './showcaseCache.ts'

/*
 * Public showcase pages (`GET /d/<id>`, `GET /d/<id>/card.png`), publishing and
 * feedback routes, and emergency moderation controls behind the `SHOWCASE`
 * switch. Kept free of Node-only imports because `service.ts` is type-checked
 * with the browser build.
 */

export const SHOWCASE_CSP =
  "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"

/** Applied to every public page answer and public error response. */
export const SHOWCASE_HEADERS: Readonly<Record<string, string>> = {
  ...KEPT_FROM_SHOWING,
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': SHOWCASE_CSP,
}

export const SHOWCASE_RETRY_AFTER_SECONDS = '5'

const SHOWCASE_API_METHODS = 'GET, POST, DELETE, OPTIONS'
const SHOWCASE_API_HEADERS = `Content-Type, Authorization, ${EDIT_HEADER}, ${PROOF_HEADER}, ${VERSION_HEADER}`
const NOINDEX: Record<string, string> = { 'X-Robots-Tag': 'noindex' }
const PUBLIC_PAGE_ROUTE = /^\/d\/([a-z0-9]{16})(\/card\.png)?$/
const MODERATE_PAGE_ROUTE = /^\/showcase\/pages\/([a-z0-9]{16})\/(hide|show)$/
const MODERATE_ACCOUNT_ROUTE = /^\/showcase\/accounts\/([A-Za-z0-9._:-]{1,128})\/(suspend|restore)$/
const REPORTS_ROUTE = '/me/moderation/reports'
const AUTHOR_LIST_ROUTE = '/me/showcase'

export type ShowcaseCardResult = {
  png: Uint8Array<ArrayBuffer>
  drawn: 'diagram' | 'stock' | 'bare'
  peakRssBytes: number
}

const PUBLIC_SITE_ORIGIN = 'https://sruja.ai'
const DISABLED_PAGE_HTML =
  `<!doctype html><html lang="en"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /><title>Page not found | Sruja</title><style>body{margin:0;font-family:ui-sans-serif,system-ui,-apple-system,sans-serif;background:#fafbfd;color:#15181e;line-height:1.5}.notice{max-width:560px;margin:64px auto;padding:24px;background:#ffffff;border:1px solid #e6e9ef;border-radius:14px}h1{margin:0;font-size:24px}.meta{margin:8px 0 16px;color:#4f5869;font-size:14px}.btn{display:inline-flex;align-items:center;min-height:36px;padding:6px 14px;border-radius:8px;font-size:14px;font-weight:500;text-decoration:none;border:1px solid #c4cad4;background:#ffffff;color:#15181e}</style></head><body><main class="notice"><h1>Page not found</h1><p class="meta">This public page is not available. Ask the sender for a current link.</p><a class="btn" href="${PUBLIC_SITE_ORIGIN}/">Back to Sruja</a></main></body></html>`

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
  renderPage(page: ShowcasePageRecord, payloadText: string | null, preRenderedSvg?: string | null, preRenderedSvgVersion?: number | null): string
  renderInlineSvg?: (diagram: PublicDiagram, authorName: string, id: string) => string | null
  renderErrorPage(title: string, message: string, options?: { retryUrl?: string }): string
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
    return reply(401, allowed, { error: 'word' }, NOINDEX)
  }
  if (!moderators.has(auth.uid)) {
    return reply(403, allowed, { error: 'word' }, NOINDEX)
  }
  return auth
}

/** Handles showcase public read and moderation routes. Returns null when `pathname` is not a showcase route. */
export async function answerShowcase(request: Request, env: Env, allowed: Allowed, now: number, pathname: string): Promise<Response | null> {
  if (!isShowcasePath(pathname)) return null

  const showcase = env.SHOWCASE
  const isPublic = isShowcasePublicPath(pathname)

  // While SHOWCASE is off, every showcase route answers as an address that does not exist.
  // Page-shaped GET/HEAD requests return neutral HTML with SHOWCASE_HEADERS.
  if (!showcase || !showcase.enabled) {
    const publicMatchOff = PUBLIC_PAGE_ROUTE.exec(pathname)
    if (publicMatchOff) {
      const wantsCard = publicMatchOff[2] === '/card.png'
      const headOnly = request.method === 'HEAD'
      if (!wantsCard && (request.method === 'GET' || headOnly)) {
        const html = showcase
          ? showcase.renderErrorPage('Page not found', 'This public page is not available. Ask the sender for a current link.')
          : DISABLED_PAGE_HTML
        return publicHtml(404, html, {}, headOnly)
      }
      return publicJson(404, { error: 'unknown' }, {}, headOnly)
    }
    return reply(404, allowed, { error: 'unknown' }, NOINDEX)
  }

  if (request.method === 'OPTIONS') {
    if (isPublic) return new Response(null, { status: 204, headers: { ...SHOWCASE_HEADERS } })
    const headers: Record<string, string> = {
      'Cache-Control': 'no-store',
      ...NOINDEX,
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

  const cache = pageCacheFor(showcase)
  const publicMatch = PUBLIC_PAGE_ROUTE.exec(pathname)
  if (publicMatch) {
    const id = publicMatch[1]!
    const wantsCard = publicMatch[2] === '/card.png'
    const headOnly = request.method === 'HEAD'
    const retryUrl = `${PUBLIC_SITE_ORIGIN}/d/${id}`
    if (request.method !== 'GET' && !headOnly) {
      return wantsCard
        ? publicJson(404, { error: 'unknown' })
        : publicHtml(404, showcase.renderErrorPage('Page not found', 'This public page could not be found. Ask the sender for a current link.'))
    }
    if (!showcase.readBound.acquire()) {
      console.warn('showcase read bound reached', { active: showcase.readBound.active, max: showcase.readBound.max })
      const retry = { 'Retry-After': SHOWCASE_RETRY_AFTER_SECONDS }
      return wantsCard
        ? publicJson(503, { error: 'busy' }, retry, headOnly)
        : publicHtml(
            503,
            showcase.renderErrorPage('Busy right now', 'Too many people are viewing public pages right now. Please try again shortly.', { retryUrl }),
            retry,
            headOnly,
          )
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
        return publicHtml(
          404,
          showcase.renderErrorPage('Page not found', 'This public page is not available. Ask the sender for a current link.'),
          {},
          headOnly,
        )
      }
      const cacheKey = showcaseCacheKey(found.page, found.payloadText, found.inlineSvg)
      let html = cache.get(cacheKey)
      if (html === undefined) {
        html = showcase.renderPage(found.page, found.payloadText, found.inlineSvg, found.svgVersion)
        cache.set(cacheKey, html)
      }
      return publicHtml(200, html, {}, headOnly)
    } catch (error) {
      console.error('showcase read failed', faultText(error))
      return wantsCard
        ? publicJson(503, { error: 'unknown' }, { 'Retry-After': SHOWCASE_RETRY_AFTER_SECONDS }, headOnly)
        : publicHtml(
            503,
            showcase.renderErrorPage('Unavailable', 'This public page could not be loaded right now.', { retryUrl }),
            { 'Retry-After': SHOWCASE_RETRY_AFTER_SECONDS },
            headOnly,
          )
    } finally {
      showcase.readBound.release()
    }
  }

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
    if (request.method !== 'GET') return reply(404, allowed, { error: 'unknown' }, NOINDEX)
    const mod = await requireModerator(request, env, allowed, showcase.moderators, now)
    if (mod instanceof Response) return mod
    try {
      const reports = await showcase.store.openReports()
      return reply(200, allowed, { reports }, NOINDEX)
    } catch (error) {
      console.error('showcase moderation reports failed', faultText(error))
      return reply(503, allowed, { error: 'unknown' }, NOINDEX)
    }
  }

  const pageModMatch = MODERATE_PAGE_ROUTE.exec(pathname)
  if (pageModMatch) {
    if (request.method !== 'POST') return reply(404, allowed, { error: 'unknown' }, NOINDEX)
    if (request.headers.has('Origin') && !allowed) return reply(403, null, { error: 'origin' }, NOINDEX)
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
        if (outcome.reason === 'missing') return reply(404, allowed, { error: 'none' }, NOINDEX)
        return reply(409, allowed, { error: outcome.reason }, NOINDEX)
      }
      if (action === 'hide') cache.deleteByPageId(id)
      return reply(200, allowed, { id, state: outcome.state }, NOINDEX)
    } catch (error) {
      console.error('showcase page moderation failed', faultText(error))
      return reply(503, allowed, { error: 'unknown' }, NOINDEX)
    }
  }

  const accountModMatch = MODERATE_ACCOUNT_ROUTE.exec(pathname)
  if (accountModMatch) {
    if (request.method !== 'POST') return reply(404, allowed, { error: 'unknown' }, NOINDEX)
    if (request.headers.has('Origin') && !allowed) return reply(403, null, { error: 'origin' }, NOINDEX)
    const mod = await requireModerator(request, env, allowed, showcase.moderators, now)
    if (mod instanceof Response) return mod
    const uid = accountModMatch[1]!
    const action = accountModMatch[2]! as 'suspend' | 'restore'
    const at = new Date(now).toISOString()
    try {
      if (action === 'suspend') {
        const result = await showcase.store.suspendAccount(uid, mod.uid, at)
        return reply(200, allowed, { uid, suspended: true, hiddenPages: result.hiddenPages }, NOINDEX)
      }
      const result = await showcase.store.restoreAccount(uid, mod.uid, at)
      return reply(200, allowed, { uid, suspended: false, restoredPages: result.restoredPages }, NOINDEX)
    } catch (error) {
      console.error('showcase account moderation failed', faultText(error))
      return reply(503, allowed, { error: 'unknown' }, NOINDEX)
    }
  }

  return reply(404, allowed, { error: 'unknown' }, NOINDEX)
}
