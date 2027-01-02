import { KEPT_FROM_SHOWING, reply, signedIn, type Allowed, type Who } from '../http.ts'
import type { Env } from '../service.ts'
import type { ShowcasePageRecord, ShowcaseStore } from '../showcaseStore.ts'
import { signInIsFresh } from './reader.ts'

/*
 * Public showcase pages (`GET /<id>`, `GET /<id>/card.png`) and emergency
 * moderation controls behind the `SHOWCASE` switch. Kept free of Node-only
 * imports because `service.ts` is type-checked with the browser build.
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
export const SHOWCASE_RETRY_AFTER_SECONDS = '5'

const PUBLIC_PAGE_ROUTE = /^\/([a-z0-9]{16})(\/card\.png)?$/
const MODERATE_PAGE_ROUTE = /^\/showcase\/pages\/([a-z0-9]{16})\/(hide|show)$/
const MODERATE_ACCOUNT_ROUTE = /^\/showcase\/accounts\/([A-Za-z0-9._:-]{1,128})\/(suspend|restore)$/
const REPORTS_ROUTE = '/me/moderation/reports'

export type ShowcaseReadBound = {
  acquire(): boolean
  release(): void
  readonly active: number
  readonly max: number
}

export type ShowcaseConfig = {
  enabled: boolean
  store: ShowcaseStore
  moderators: ReadonlySet<string>
  readBound: ShowcaseReadBound
  renderPage(page: ShowcasePageRecord, payloadText: string | null): string
  renderErrorPage(title: string, message: string): string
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
    pathname.startsWith('/showcase/')
  )
}

function publicJson(status: number, body: Record<string, unknown>, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...SHOWCASE_HEADERS, 'Content-Type': 'application/json', ...extra },
  })
}

function publicHtml(status: number, html: string, extra: Record<string, string> = {}): Response {
  return new Response(html, {
    status,
    headers: { ...SHOWCASE_HEADERS, 'Content-Type': 'text/html; charset=utf-8', ...extra },
  })
}

function publicPng(bytes: Uint8Array<ArrayBuffer>): Response {
  return new Response(bytes, {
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
    return isPublic ? publicJson(404, { error: 'unknown' }) : reply(404, allowed, { error: 'unknown' })
  }

  const publicMatch = PUBLIC_PAGE_ROUTE.exec(pathname)
  if (publicMatch) {
    const id = publicMatch[1]!
    const wantsCard = publicMatch[2] === '/card.png'
    if (request.method !== 'GET') {
      return wantsCard
        ? publicJson(404, { error: 'unknown' })
        : publicHtml(404, showcase.renderErrorPage('Page not found', 'This public page could not be found.'))
    }
    if (!showcase.readBound.acquire()) {
      console.warn('showcase read bound reached', { active: showcase.readBound.active, max: showcase.readBound.max })
      const retry = { 'Retry-After': SHOWCASE_RETRY_AFTER_SECONDS }
      return wantsCard
        ? publicJson(503, { error: 'busy' }, retry)
        : publicHtml(503, showcase.renderErrorPage('Busy right now', 'Too many people are viewing public pages right now. Please try again shortly.'), retry)
    }
    try {
      if (wantsCard) {
        const png = await showcase.store.readPublicCard(id)
        if (!png) return publicJson(404, { error: 'none' })
        return publicPng(png)
      }
      const found = await showcase.store.readPublicPage(id)
      if (!found) {
        return publicHtml(404, showcase.renderErrorPage('Page not found', 'This public page is not available.'))
      }
      return publicHtml(200, showcase.renderPage(found.page, found.payloadText))
    } catch {
      return wantsCard
        ? publicJson(503, { error: 'unknown' }, { 'Retry-After': SHOWCASE_RETRY_AFTER_SECONDS })
        : publicHtml(
            503,
            showcase.renderErrorPage('Unavailable', 'This public page could not be loaded right now.'),
            { 'Retry-After': SHOWCASE_RETRY_AFTER_SECONDS },
          )
    } finally {
      showcase.readBound.release()
    }
  }

  if (pathname === REPORTS_ROUTE) {
    if (request.method !== 'GET') return reply(404, allowed, { error: 'unknown' })
    const mod = await requireModerator(request, env, allowed, showcase.moderators, now)
    if (mod instanceof Response) return mod
    try {
      const reports = await showcase.store.openReports()
      return reply(200, allowed, { reports })
    } catch {
      return reply(503, allowed, { error: 'unknown' })
    }
  }

  const pageModMatch = MODERATE_PAGE_ROUTE.exec(pathname)
  if (pageModMatch) {
    if (request.method !== 'POST') return reply(404, allowed, { error: 'unknown' })
    if (request.headers.has('Origin') && !allowed) return reply(403, null, { error: 'origin' })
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
        if (outcome.reason === 'missing') return reply(404, allowed, { error: 'none' })
        return reply(409, allowed, { error: outcome.reason })
      }
      return reply(200, allowed, { id, state: outcome.state })
    } catch {
      return reply(503, allowed, { error: 'unknown' })
    }
  }

  const accountModMatch = MODERATE_ACCOUNT_ROUTE.exec(pathname)
  if (accountModMatch) {
    if (request.method !== 'POST') return reply(404, allowed, { error: 'unknown' })
    if (request.headers.has('Origin') && !allowed) return reply(403, null, { error: 'origin' })
    const mod = await requireModerator(request, env, allowed, showcase.moderators, now)
    if (mod instanceof Response) return mod
    const uid = accountModMatch[1]!
    const action = accountModMatch[2]! as 'suspend' | 'restore'
    const at = new Date(now).toISOString()
    try {
      if (action === 'suspend') {
        const result = await showcase.store.suspendAccount(uid, mod.uid, at)
        return reply(200, allowed, { uid, suspended: true, hiddenPages: result.hiddenPages })
      }
      const result = await showcase.store.restoreAccount(uid, mod.uid, at)
      return reply(200, allowed, { uid, suspended: false, restoredPages: result.restoredPages })
    } catch {
      return reply(503, allowed, { error: 'unknown' })
    }
  }

  return reply(404, allowed, { error: 'unknown' })
}
