import { PROOF_HEADER, onThisMachine } from '../../../src/io/shareProtocol.ts'
import { PUBLIC_LIMITS, publicBytes } from '../../../src/io/publicDiagramFormat.ts'
import { readPublicDiagram } from '../../../src/io/publicDiagramRead.ts'
import { cardPacks } from '../card/packs.ts'
import { counted, proves, readToLimit, reply, signedIn, type Allowed, type Who } from '../http.ts'
import type { Env } from '../service.ts'
import {
  SHOWCASE_REPORT_DETAILS_MAX,
  SHOWCASE_REPORT_REASON_MAX,
  type ShowcasePageRecord,
} from '../showcaseStore.ts'
import { cleanAuthorName, cleanShowcaseText, isSafeShowcaseText } from '../showcaseText.ts'
import { signInIsFresh } from './reader.ts'
import type { ShowcaseConfig } from './showcase.ts'

/*
 * Write, copy, open-counter, anonymous report, and author listing routes for
 * public showcase pages behind `SHOWCASE`. Kept free of Node-only imports
 * because `service.ts` is type-checked with the browser build.
 */

export const SHOWCASE_SITE_ORIGIN = 'https://sruja.ai'
export const SHOWCASE_MAX_PNG_BYTES = 300_000
export const SHOWCASE_PUBLISH_MAX_BODY_BYTES = PUBLIC_LIMITS.bytes + 4096
export const SHOWCASE_REPORT_MAX_BODY_BYTES = 4096

const PUBLISH_ROUTE = '/showcase/pages'
const AUTHOR_LIST_ROUTE = '/me/showcase'
const PAGE_ID_ROUTE = /^\/showcase\/pages\/([a-z0-9]{16})$/
const PAGE_COPY_ROUTE = /^\/showcase\/pages\/([a-z0-9]{16})\/copy$/
const PAGE_OPENED_ROUTE = /^\/showcase\/pages\/([a-z0-9]{16})\/opened$/
const PAGE_REPORT_ROUTE = /^\/showcase\/pages\/([a-z0-9]{16})\/report$/

const NOINDEX: Record<string, string> = { 'X-Robots-Tag': 'noindex' }
const ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789'

function apiReply(status: number, allowed: Allowed, body: Record<string, unknown>, extra: Record<string, string> = {}): Response {
  return reply(status, allowed, body, { ...NOINDEX, ...extra })
}

/** Generates a uniform random 16-character lowercase `[a-z0-9]` page id using rejection sampling. */
export function newShowcasePageId(): string {
  const bytes = new Uint8Array(24)
  let id = ''
  while (id.length < 16) {
    crypto.getRandomValues(bytes)
    for (const byte of bytes) {
      // 252 = 36 * 7 keeps all 36 characters uniformly distributed.
      if (byte < 252 && id.length < 16) id += ID_ALPHABET[byte % 36]
    }
  }
  return id
}

function forThisMachine(env: Env): boolean {
  const pages = (env.ALLOWED_ORIGINS ?? '').split(',').filter((named) => named.trim() !== '')
  return pages.length > 0 && pages.every(onThisMachine)
}

async function checkHumanProof(request: Request, env: Env, allowed: Allowed): Promise<Response | null> {
  const site = env.TURNSTILE_SITE_KEY ?? ''
  const secret = env.TURNSTILE_SECRET_KEY ?? ''
  if (site === '' || secret === '') {
    if (site !== secret) return apiReply(503, allowed, { error: 'setup' })
    if (!forThisMachine(env)) return apiReply(503, allowed, { error: 'setup' })
    return null
  }
  const ok = await proves(request.headers.get(PROOF_HEADER), env.clientAddress(request), secret, env.TURNSTILE_HOSTNAME)
  return ok ? null : apiReply(403, allowed, { error: 'proof' })
}

async function requireFreshUser(request: Request, env: Env, allowed: Allowed, now: number): Promise<Who | Response> {
  const auth = await signedIn(request, env)
  if (auth === null || auth === 'refused' || auth.needsSession || !signInIsFresh(auth, now)) {
    return apiReply(401, allowed, { error: 'word' })
  }
  return auth
}

function limitRefusal(reason: 'suspended' | 'daily-limit' | 'live-limit', allowed: Allowed): Response {
  return reason === 'suspended'
    ? apiReply(403, allowed, { error: 'suspended' })
    : apiReply(429, allowed, { error: reason })
}

function pageSummary(page: ShowcasePageRecord): Record<string, unknown> {
  return {
    id: page.id,
    url: `${SHOWCASE_SITE_ORIGIN}/${page.id}`,
    cardUrl: `${SHOWCASE_SITE_ORIGIN}/${page.id}/card.png`,
    title: cleanShowcaseText(page.title, PUBLIC_LIMITS.title),
    licence: page.licence,
    state: page.state,
    ...(page.stockCard === true ? { stockCard: true } : {}),
    createdAt: page.createdAt,
    updatedAt: page.updatedAt,
    ...(page.withdrawnAt ? { withdrawnAt: page.withdrawnAt } : {}),
    opens: page.opens,
  }
}

function parseReportBody(raw: unknown): { ok: true; targetType: 'page' | 'review'; reason: string; details?: string } | { ok: false } {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ok: false }
  const obj = raw as Record<string, unknown>
  for (const key of Object.keys(obj)) {
    if (key !== 'reason' && key !== 'details' && key !== 'targetType') return { ok: false }
  }
  if (!isSafeShowcaseText(obj.reason, SHOWCASE_REPORT_REASON_MAX)) return { ok: false }
  const reason = obj.reason.trim()
  let targetType: 'page' | 'review' = 'page'
  if (obj.targetType !== undefined) {
    if (obj.targetType !== 'page' && obj.targetType !== 'review') return { ok: false }
    targetType = obj.targetType
  }
  let details: string | undefined
  if (obj.details !== undefined) {
    if (typeof obj.details !== 'string') return { ok: false }
    if (obj.details.trim() !== '') {
      if (!isSafeShowcaseText(obj.details, SHOWCASE_REPORT_DETAILS_MAX)) return { ok: false }
      details = obj.details.trim()
    }
  }
  return { ok: true, targetType, reason, ...(details !== undefined ? { details } : {}) }
}

/** Handles publish, withdraw, copy, opened, report, and author-listing showcase routes. Returns null when unmatched. */
export async function answerShowcaseAction(
  request: Request,
  env: Env,
  allowed: Allowed,
  now: number,
  pathname: string,
  showcase: ShowcaseConfig,
  evictPage: (id: string) => void,
  logFault: (label: string, error: unknown) => void,
): Promise<Response | null> {
  if (pathname === AUTHOR_LIST_ROUTE) {
    if (request.method !== 'GET') return apiReply(404, allowed, { error: 'unknown' })
    const auth = await requireFreshUser(request, env, allowed, now)
    if (auth instanceof Response) return auth
    try {
      const pages = await showcase.store.listAuthorPages(auth.uid)
      return apiReply(200, allowed, { pages: pages.map(pageSummary) })
    } catch (error) {
      logFault('showcase author list failed', error)
      return apiReply(503, allowed, { error: 'unknown' })
    }
  }

  if (pathname === PUBLISH_ROUTE) {
    if (request.method !== 'POST') return apiReply(404, allowed, { error: 'unknown' })
    if (request.headers.has('Origin') && !allowed) return apiReply(403, null, { error: 'origin', ...NOINDEX })
    const auth = await requireFreshUser(request, env, allowed, now)
    if (auth instanceof Response) return auth
    // #1495 explicitly requires Turnstile for GitHub sign-ins on public page publishes
    // (even when confirmed, unlike #1549's sealed-link rule).
    if (auth.signInProvider === 'github.com') {
      const proofError = await checkHumanProof(request, env, allowed)
      if (proofError) return proofError
    }
    const contentLength = Number(request.headers.get('Content-Length'))
    if (Number.isFinite(contentLength) && contentLength > SHOWCASE_PUBLISH_MAX_BODY_BYTES) {
      return apiReply(413, allowed, { error: 'size' })
    }
    const rawBody = await readToLimit(request, SHOWCASE_PUBLISH_MAX_BODY_BYTES)
    if (!rawBody.ok) {
      return apiReply(rawBody.reason === 'size' ? 413 : 400, allowed, { error: rawBody.reason })
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(new TextDecoder().decode(rawBody.bytes))
    } catch {
      return apiReply(400, allowed, { error: 'shape', reason: 'not valid JSON' })
    }
    const checked = readPublicDiagram(parsed, cardPacks)
    if (!checked.ok) {
      return apiReply(400, allowed, { error: 'shape', reason: checked.reason })
    }
    const payloadText = JSON.stringify(checked.diagram)
    if (publicBytes(payloadText) > PUBLIC_LIMITS.bytes) {
      return apiReply(413, allowed, { error: 'size' })
    }
    if (!showcase.drawCard) {
      return apiReply(503, allowed, { error: 'setup' })
    }

    const authorName = cleanAuthorName(auth.displayName)
    const at = new Date(now).toISOString()
    const day = at.slice(0, 10)
    try {
      // Pre-check suspension and limits before spawning the isolated card drawer.
      const eligible = await showcase.store.checkPublishEligibility(auth.uid, day, showcase.limits)
      if (!eligible.ok) return limitRefusal(eligible.reason, allowed)

      const drawn = await showcase.drawCard(checked.diagram, authorName, { signal: request.signal })
      let cardPng = drawn.png
      let cardKind = drawn.drawn
      if (cardPng.byteLength === 0 || cardPng.byteLength > SHOWCASE_MAX_PNG_BYTES) {
        if (!showcase.bareCardPng) return apiReply(503, allowed, { error: 'card' })
        cardPng = showcase.bareCardPng()
        cardKind = 'bare'
      }
      const stockCard = cardKind !== 'diagram'
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const id = newShowcasePageId()
        const inlineSvg = stockCard ? null : (showcase.renderInlineSvg?.(checked.diagram, authorName, id) ?? null)
        const outcome = await showcase.store.publishPage(
          {
            id,
            ownerUid: auth.uid,
            authorName,
            title: checked.diagram.title,
            licence: checked.diagram.licence,
            payloadText,
            inlineSvg,
            cardPng,
            stockCard,
            at,
            day,
          },
          showcase.limits,
        )
        if (outcome.ok) {
          return apiReply(201, allowed, {
            id,
            url: `${SHOWCASE_SITE_ORIGIN}/${id}`,
            cardUrl: `${SHOWCASE_SITE_ORIGIN}/${id}/card.png`,
            title: checked.diagram.title,
            licence: checked.diagram.licence,
            authorName,
            createdAt: at,
            stockCard,
            card: cardKind,
          })
        }
        if (outcome.reason !== 'collision') return limitRefusal(outcome.reason, allowed)
      }
      return apiReply(503, allowed, { error: 'unknown' })
    } catch (error) {
      logFault('showcase publish failed', error)
      return apiReply(503, allowed, { error: 'unknown' })
    }
  }

  const pageIdMatch = PAGE_ID_ROUTE.exec(pathname)
  if (pageIdMatch) {
    if (request.method !== 'DELETE') return apiReply(404, allowed, { error: 'unknown' })
    if (request.headers.has('Origin') && !allowed) return apiReply(403, null, { error: 'origin', ...NOINDEX })
    const auth = await requireFreshUser(request, env, allowed, now)
    if (auth instanceof Response) return auth
    const id = pageIdMatch[1]!
    const at = new Date(now).toISOString()
    try {
      const outcome = await showcase.store.withdrawPage(id, auth.uid, at)
      if (!outcome.ok) {
        return outcome.reason === 'missing'
          ? apiReply(404, allowed, { error: 'none' })
          : apiReply(403, allowed, { error: 'word' })
      }
      evictPage(id)
      return apiReply(200, allowed, { id, state: 'withdrawn' })
    } catch (error) {
      logFault('showcase withdraw failed', error)
      return apiReply(503, allowed, { error: 'unknown' })
    }
  }

  const copyMatch = PAGE_COPY_ROUTE.exec(pathname)
  if (copyMatch) {
    const headOnly = request.method === 'HEAD'
    if (request.method !== 'GET' && !headOnly) return apiReply(404, allowed, { error: 'unknown' })
    if (!showcase.readBound.acquire()) {
      console.warn('showcase read bound reached', { active: showcase.readBound.active, max: showcase.readBound.max })
      return headOnly
        ? reply(503, allowed, undefined, { ...NOINDEX, 'Cache-Control': 'no-store', 'Retry-After': '5' })
        : apiReply(503, allowed, { error: 'busy' }, { 'Retry-After': '5' })
    }
    const id = copyMatch[1]!
    try {
      const found = await showcase.store.readPublicPage(id)
      if (!found || found.payloadText === null) {
        return headOnly
          ? reply(404, allowed, undefined, { ...NOINDEX, 'Cache-Control': 'no-store' })
          : apiReply(404, allowed, { error: 'none' })
      }
      let checked: ReturnType<typeof readPublicDiagram>
      try {
        checked = readPublicDiagram(JSON.parse(found.payloadText), cardPacks)
      } catch {
        return headOnly
          ? reply(404, allowed, undefined, { ...NOINDEX, 'Cache-Control': 'no-store' })
          : apiReply(404, allowed, { error: 'none' })
      }
      if (!checked.ok) {
        return headOnly
          ? reply(404, allowed, undefined, { ...NOINDEX, 'Cache-Control': 'no-store' })
          : apiReply(404, allowed, { error: 'none' })
      }
      if (headOnly) {
        return reply(200, allowed, undefined, { ...NOINDEX, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      }
      return apiReply(200, allowed, {
        diagram: checked.diagram,
        source: {
          id: found.page.id,
          title: cleanShowcaseText(found.page.title, PUBLIC_LIMITS.title),
          author: cleanAuthorName(found.page.authorName),
          url: `${SHOWCASE_SITE_ORIGIN}/${found.page.id}`,
          licence: found.page.licence,
        },
      })
    } catch (error) {
      logFault('showcase copy failed', error)
      return headOnly
        ? reply(503, allowed, undefined, { ...NOINDEX, 'Cache-Control': 'no-store', 'Retry-After': '5' })
        : apiReply(503, allowed, { error: 'unknown' }, { 'Retry-After': '5' })
    } finally {
      showcase.readBound.release()
    }
  }

  const openedMatch = PAGE_OPENED_ROUTE.exec(pathname)
  if (openedMatch) {
    if (request.method !== 'POST') return apiReply(404, allowed, { error: 'unknown' })
    if (request.headers.has('Origin') && !allowed) return apiReply(403, null, { error: 'origin', ...NOINDEX })
    if (!showcase.readBound.acquire()) {
      console.warn('showcase read bound reached', { active: showcase.readBound.active, max: showcase.readBound.max })
      return apiReply(503, allowed, { error: 'busy' }, { 'Retry-After': '5' })
    }
    const id = openedMatch[1]!
    try {
      const outcome = await showcase.store.recordOpen(id)
      if (!outcome.ok) return apiReply(404, allowed, { error: 'none' })
      return apiReply(200, allowed, { id, opens: outcome.opens })
    } catch (error) {
      logFault('showcase opened failed', error)
      return apiReply(503, allowed, { error: 'unknown' })
    } finally {
      showcase.readBound.release()
    }
  }

  const reportMatch = PAGE_REPORT_ROUTE.exec(pathname)
  if (reportMatch) {
    if (request.method !== 'POST') return apiReply(404, allowed, { error: 'unknown' })
    if (request.headers.has('Origin') && !allowed) return apiReply(403, null, { error: 'origin', ...NOINDEX })
    const from = env.clientAddress(request)
    if (env.UPLOADS && !(await env.UPLOADS.limit({ key: `showcase-report:${counted(from)}` })).success) {
      return apiReply(429, allowed, { error: 'often' })
    }
    const proofError = await checkHumanProof(request, env, allowed)
    if (proofError) return proofError
    const contentLength = Number(request.headers.get('Content-Length'))
    if (Number.isFinite(contentLength) && contentLength > SHOWCASE_REPORT_MAX_BODY_BYTES) {
      return apiReply(413, allowed, { error: 'size' })
    }
    const rawBody = await readToLimit(request, SHOWCASE_REPORT_MAX_BODY_BYTES)
    if (!rawBody.ok) {
      return apiReply(rawBody.reason === 'size' ? 413 : 400, allowed, { error: rawBody.reason })
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(new TextDecoder().decode(rawBody.bytes))
    } catch {
      return apiReply(400, allowed, { error: 'word' })
    }
    const valid = parseReportBody(parsed)
    if (!valid.ok) return apiReply(400, allowed, { error: 'word' })

    const id = reportMatch[1]!
    const at = new Date(now).toISOString()
    try {
      // Never read Authorization or pass any reporter identity/address into createReport.
      const outcome = await showcase.store.createReport({
        targetId: id,
        targetType: valid.targetType,
        reason: valid.reason,
        ...(valid.details !== undefined ? { details: valid.details } : {}),
        at,
      })
      if (!outcome.ok) {
        // Neutral refusal revealing nothing about whether the page was missing, hidden, withdrawn, or suspended.
        return apiReply(404, allowed, { error: 'unavailable' })
      }
      return apiReply(201, allowed, { ok: true })
    } catch (error) {
      logFault('showcase report failed', error)
      return apiReply(503, allowed, { error: 'unknown' })
    }
  }

  return null
}
