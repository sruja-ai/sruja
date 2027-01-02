import { PUBLIC_LIMITS, publicBytes } from '../../../src/io/publicDiagramFormat.ts'
import { readPublicDiagram } from '../../../src/io/publicDiagramRead.ts'
import { cardPacks } from '../card/packs.ts'
import { counted, readToLimit, reply, withinReadBudget, type Allowed } from '../http.ts'
import type { Env } from '../service.ts'
import { cleanAuthorName, cleanShowcaseText } from '../showcaseText.ts'
import type { ShowcaseConfig } from './showcase.ts'
import {
  SHOWCASE_MAX_PNG_BYTES,
  SHOWCASE_NOINDEX,
  SHOWCASE_PUBLISH_MAX_BODY_BYTES,
  SHOWCASE_REPORT_MAX_BODY_BYTES,
  SHOWCASE_SITE_ORIGIN,
  apiReply,
  checkHumanProof,
  limitRefusal,
  newShowcasePageId,
  pageSummary,
  parsePublishRequest,
  parseReportBody,
  requireFreshUser,
} from './showcaseWriteHelpers.ts'

export { SHOWCASE_MAX_PNG_BYTES, SHOWCASE_SITE_ORIGIN, newShowcasePageId } from './showcaseWriteHelpers.ts'

/*
 * Write, copy, open-counter, anonymous report, and author listing routes for
 * public showcase pages behind `SHOWCASE`. Kept free of Node-only imports
 * because `service.ts` is type-checked with the browser build.
 */

const PUBLISH_ROUTE = '/showcase/pages'
const AUTHOR_LIST_ROUTE = '/me/showcase'
const PAGE_ID_ROUTE = /^\/showcase\/pages\/([a-z0-9]{16})$/
const PAGE_COPY_ROUTE = /^\/showcase\/pages\/([a-z0-9]{16})\/copy$/
const PAGE_OPENED_ROUTE = /^\/showcase\/pages\/([a-z0-9]{16})\/opened$/
const PAGE_REPORT_ROUTE = /^\/showcase\/pages\/([a-z0-9]{16})\/report$/

const inFlightPublishes = new WeakMap<ShowcaseConfig, Set<string>>()
function activePublishesFor(showcase: ShowcaseConfig): Set<string> {
  const existing = inFlightPublishes.get(showcase)
  if (existing) return existing
  const created = new Set<string>()
  inFlightPublishes.set(showcase, created)
  return created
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
    if (!(await withinReadBudget(env, auth.uid))) return apiReply(429, allowed, { error: 'often' })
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
    if (request.headers.has('Origin') && !allowed) return apiReply(403, null, { error: 'origin', ...SHOWCASE_NOINDEX })
    const auth = await requireFreshUser(request, env, allowed, now)
    if (auth instanceof Response) return auth
    // #1495 explicitly requires Turnstile for GitHub sign-ins on public page publishes
    // (even when confirmed, unlike #1549's sealed-link rule).
    if (auth.signInProvider === 'github.com') {
      const proofError = await checkHumanProof(request, env, allowed)
      if (proofError) return proofError
    }
    // Rate-limit publish attempts per account BEFORE reading or parsing the body.
    if (env.UPLOADS && !(await env.UPLOADS.limit({ key: `showcase-publish:${auth.uid}` })).success) {
      return apiReply(429, allowed, { error: 'often' })
    }
    // Allow at most one in-flight publish/draw per account per instance.
    const active = activePublishesFor(showcase)
    if (active.has(auth.uid)) return apiReply(429, allowed, { error: 'busy' })
    active.add(auth.uid)
    try {
      const contentLength = Number(request.headers.get('Content-Length'))
      if (Number.isFinite(contentLength) && contentLength > SHOWCASE_PUBLISH_MAX_BODY_BYTES) {
        return apiReply(413, allowed, { error: 'size' })
      }
      const rawBody = await readToLimit(request, SHOWCASE_PUBLISH_MAX_BODY_BYTES)
      if (!rawBody.ok) return apiReply(rawBody.reason === 'size' ? 413 : 400, allowed, { error: rawBody.reason })
      let parsed: unknown
      try {
        parsed = JSON.parse(new TextDecoder().decode(rawBody.bytes))
      } catch {
        return apiReply(400, allowed, { error: 'shape', reason: 'not valid JSON' })
      }
      const requestBody = parsePublishRequest(parsed)
      if (!requestBody.ok) return apiReply(400, allowed, { error: requestBody.error, reason: requestBody.reason })
      const checked = readPublicDiagram(requestBody.diagram, cardPacks)
      if (!checked.ok) return apiReply(400, allowed, { error: 'shape', reason: checked.reason })
      const payloadText = JSON.stringify(checked.diagram)
      if (publicBytes(payloadText) > PUBLIC_LIMITS.bytes) return apiReply(413, allowed, { error: 'size' })
      if (!showcase.drawCard) return apiReply(503, allowed, { error: 'setup' })
      if (request.signal.aborted) return apiReply(499, allowed, { error: 'aborted' })

      // Freeze only the explicitly confirmed credit (or "" to omit); never infer from email or token name.
      const authorName = requestBody.creditName
      const at = new Date(now).toISOString()
      const day = at.slice(0, 10)
      // Pre-check suspension and limits before spawning the isolated card drawer.
      const eligible = await showcase.store.checkPublishEligibility(auth.uid, day, showcase.limits)
      if (!eligible.ok) return limitRefusal(eligible.reason, allowed)
      if (request.signal.aborted) return apiReply(499, allowed, { error: 'aborted' })

      const drawn = await showcase.drawCard(checked.diagram, authorName, { signal: request.signal })
      if (request.signal.aborted) return apiReply(499, allowed, { error: 'aborted' })
      let cardPng = drawn.png
      let cardKind = drawn.drawn
      if (cardPng.byteLength === 0 || cardPng.byteLength > SHOWCASE_MAX_PNG_BYTES) {
        if (!showcase.bareCardPng) return apiReply(503, allowed, { error: 'card' })
        cardPng = showcase.bareCardPng()
        cardKind = 'bare'
      }
      const stockCard = cardKind !== 'diagram'
      for (let attempt = 0; attempt < 3; attempt += 1) {
        if (request.signal.aborted) return apiReply(499, allowed, { error: 'aborted' })
        const id = newShowcasePageId()
        // Always store the inline SVG from the validated diagram even when card.png fell back to stock or bare.
        const inlineSvg = showcase.renderInlineSvg?.(checked.diagram, authorName, id) ?? null
        const outcome = await showcase.store.publishPage(
          { id, ownerUid: auth.uid, authorName, title: checked.diagram.title, licence: checked.diagram.licence, payloadText, inlineSvg, cardPng, stockCard, at, day },
          showcase.limits,
        )
        if (outcome.ok) {
          return apiReply(201, allowed, {
            id,
            url: `${SHOWCASE_SITE_ORIGIN}/d/${id}`,
            cardUrl: `${SHOWCASE_SITE_ORIGIN}/d/${id}/card.png`,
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
    } finally {
      active.delete(auth.uid)
    }
  }

  const pageIdMatch = PAGE_ID_ROUTE.exec(pathname)
  if (pageIdMatch) {
    if (request.method !== 'DELETE') return apiReply(404, allowed, { error: 'unknown' })
    if (request.headers.has('Origin') && !allowed) return apiReply(403, null, { error: 'origin', ...SHOWCASE_NOINDEX })
    const auth = await requireFreshUser(request, env, allowed, now)
    if (auth instanceof Response) return auth
    const id = pageIdMatch[1]!
    try {
      const outcome = await showcase.store.withdrawPage(id, auth.uid, new Date(now).toISOString())
      if (!outcome.ok) {
        return outcome.reason === 'missing' ? apiReply(404, allowed, { error: 'none' }) : apiReply(403, allowed, { error: 'word' })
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
        ? reply(503, allowed, undefined, { ...SHOWCASE_NOINDEX, 'Cache-Control': 'no-store', 'Retry-After': '5' })
        : apiReply(503, allowed, { error: 'busy' }, { 'Retry-After': '5' })
    }
    const id = copyMatch[1]!
    try {
      const found = await showcase.store.readPublicPage(id)
      if (!found || found.payloadText === null) {
        return headOnly ? reply(404, allowed, undefined, { ...SHOWCASE_NOINDEX, 'Cache-Control': 'no-store' }) : apiReply(404, allowed, { error: 'none' })
      }
      let checked: ReturnType<typeof readPublicDiagram>
      try {
        checked = readPublicDiagram(JSON.parse(found.payloadText), cardPacks)
      } catch {
        return headOnly ? reply(404, allowed, undefined, { ...SHOWCASE_NOINDEX, 'Cache-Control': 'no-store' }) : apiReply(404, allowed, { error: 'none' })
      }
      if (!checked.ok) {
        return headOnly ? reply(404, allowed, undefined, { ...SHOWCASE_NOINDEX, 'Cache-Control': 'no-store' }) : apiReply(404, allowed, { error: 'none' })
      }
      if (headOnly) {
        return reply(200, allowed, undefined, { ...SHOWCASE_NOINDEX, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      }
      return apiReply(200, allowed, {
        diagram: checked.diagram,
        source: {
          id: found.page.id,
          title: cleanShowcaseText(found.page.title, PUBLIC_LIMITS.title),
          author: cleanAuthorName(found.page.authorName),
          url: `${SHOWCASE_SITE_ORIGIN}/d/${found.page.id}`,
          licence: found.page.licence,
        },
      })
    } catch (error) {
      logFault('showcase copy failed', error)
      return headOnly
        ? reply(503, allowed, undefined, { ...SHOWCASE_NOINDEX, 'Cache-Control': 'no-store', 'Retry-After': '5' })
        : apiReply(503, allowed, { error: 'unknown' }, { 'Retry-After': '5' })
    } finally {
      showcase.readBound.release()
    }
  }

  const openedMatch = PAGE_OPENED_ROUTE.exec(pathname)
  if (openedMatch) {
    if (request.method !== 'POST') return apiReply(404, allowed, { error: 'unknown' })
    if (request.headers.has('Origin') && !allowed) return apiReply(403, null, { error: 'origin', ...SHOWCASE_NOINDEX })
    // Rate-limit per network address without touching the shared public read bound.
    const from = env.clientAddress(request)
    if (env.UPLOADS && !(await env.UPLOADS.limit({ key: `showcase-open:${counted(from)}` })).success) {
      return apiReply(429, allowed, { error: 'often' })
    }
    try {
      const outcome = await showcase.store.recordOpen(openedMatch[1]!)
      if (!outcome.ok) return apiReply(404, allowed, { error: 'none' })
      return apiReply(200, allowed, { ok: true })
    } catch (error) {
      logFault('showcase opened failed', error)
      return apiReply(503, allowed, { error: 'unknown' })
    }
  }

  const reportMatch = PAGE_REPORT_ROUTE.exec(pathname)
  if (reportMatch) {
    if (request.method !== 'POST') return apiReply(404, allowed, { error: 'unknown' })
    if (request.headers.has('Origin') && !allowed) return apiReply(403, null, { error: 'origin', ...SHOWCASE_NOINDEX })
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
    if (!rawBody.ok) return apiReply(rawBody.reason === 'size' ? 413 : 400, allowed, { error: rawBody.reason })
    let parsed: unknown
    try {
      parsed = JSON.parse(new TextDecoder().decode(rawBody.bytes))
    } catch {
      return apiReply(400, allowed, { error: 'word' })
    }
    const valid = parseReportBody(parsed)
    if (!valid.ok) return apiReply(400, allowed, { error: 'word' })
    try {
      // Never read Authorization or pass any reporter identity/address into createReport.
      const outcome = await showcase.store.createReport({
        targetId: reportMatch[1]!,
        targetType: valid.targetType,
        reason: valid.reason,
        ...(valid.details !== undefined ? { details: valid.details } : {}),
        at: new Date(now).toISOString(),
      })
      if (!outcome.ok) return apiReply(404, allowed, { error: 'unavailable' })
      return apiReply(201, allowed, { ok: true })
    } catch (error) {
      logFault('showcase report failed', error)
      return apiReply(503, allowed, { error: 'unknown' })
    }
  }

  return null
}
