import { PROOF_HEADER, onThisMachine } from '../../../src/io/shareProtocol.ts'
import { PUBLIC_LIMITS } from '../../../src/io/publicDiagramFormat.ts'
import { proves, reply, signedIn, type Allowed, type Who } from '../http.ts'
import type { Env } from '../service.ts'
import { SHOWCASE_REPORT_DETAILS_MAX, SHOWCASE_REPORT_REASON_MAX, type ShowcasePageRecord } from '../showcaseStore.ts'
import { cleanAuthorName, cleanShowcaseText, isSafeShowcaseText, SHOWCASE_AUTHOR_MAX } from '../showcaseText.ts'
import { signInIsFresh } from './reader.ts'

/*
 * Pure validation, ID generation, Turnstile check, and response helpers for
 * `showcaseWrite.ts`. Kept free of Node-only imports so `service.ts`
 * type-checks in the browser build.
 */

export const SHOWCASE_SITE_ORIGIN = 'https://sruja.ai'
export const SHOWCASE_MAX_PNG_BYTES = 300_000
export const SHOWCASE_PUBLISH_MAX_BODY_BYTES = PUBLIC_LIMITS.bytes + 4096
export const SHOWCASE_REPORT_MAX_BODY_BYTES = 4096
export const SHOWCASE_NOINDEX: Record<string, string> = { 'X-Robots-Tag': 'noindex' }

const ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789'

export function apiReply(status: number, allowed: Allowed, body: Record<string, unknown>, extra: Record<string, string> = {}): Response {
  return reply(status, allowed, body, { ...SHOWCASE_NOINDEX, ...extra })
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

export async function checkHumanProof(request: Request, env: Env, allowed: Allowed): Promise<Response | null> {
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

export async function requireFreshUser(request: Request, env: Env, allowed: Allowed, now: number): Promise<Who | Response> {
  const auth = await signedIn(request, env)
  if (auth === null || auth === 'refused' || auth.needsSession || !signInIsFresh(auth, now)) {
    return apiReply(401, allowed, { error: 'word' })
  }
  return auth
}

export function limitRefusal(reason: 'suspended' | 'daily-limit' | 'live-limit', allowed: Allowed): Response {
  return reason === 'suspended'
    ? apiReply(403, allowed, { error: 'suspended' })
    : apiReply(429, allowed, { error: reason })
}

export function pageSummary(page: ShowcasePageRecord): Record<string, unknown> {
  return {
    id: page.id,
    url: `${SHOWCASE_SITE_ORIGIN}/d/${page.id}`,
    cardUrl: `${SHOWCASE_SITE_ORIGIN}/d/${page.id}/card.png`,
    title: cleanShowcaseText(page.title, PUBLIC_LIMITS.title),
    authorName: cleanAuthorName(page.authorName),
    licence: page.licence,
    state: page.state,
    ...(page.stockCard === true ? { stockCard: true } : {}),
    createdAt: page.createdAt,
    updatedAt: page.updatedAt,
    ...(page.withdrawnAt ? { withdrawnAt: page.withdrawnAt } : {}),
    // Withdrawn pages skip counter reads, so omit `opens` rather than implying zero opens.
    ...(page.state === 'withdrawn' ? {} : { opens: page.opens }),
  }
}

export type ParsedPublishRequest =
  | { ok: true; diagram: unknown; creditName: string }
  | { ok: false; error: 'shape' | 'credit'; reason: string }

/**
 * Parses the `POST /showcase/pages` wrapper binding explicit author credit
 * confirmation separately from the closed `PublicDiagram` payload.
 * Never infers credit from account email or token displayName.
 */
export function parsePublishRequest(raw: unknown): ParsedPublishRequest {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, error: 'shape', reason: 'expected a JSON object' }
  }
  const obj = raw as Record<string, unknown>
  for (const key of Object.keys(obj)) {
    if (key !== 'diagram' && key !== 'creditConfirmed' && key !== 'creditName') {
      return { ok: false, error: 'shape', reason: 'unexpected field' }
    }
  }
  if (obj.creditConfirmed !== true) {
    return { ok: false, error: 'credit', reason: 'explicit credit confirmation is required' }
  }
  let creditName = ''
  if (obj.creditName !== undefined) {
    if (typeof obj.creditName !== 'string') {
      return { ok: false, error: 'credit', reason: 'invalid credit name' }
    }
    const trimmed = obj.creditName.trim()
    if (trimmed !== '') {
      if (!isSafeShowcaseText(trimmed, SHOWCASE_AUTHOR_MAX)) {
        return { ok: false, error: 'credit', reason: 'invalid credit name' }
      }
      creditName = trimmed
    }
  }
  if (!('diagram' in obj) || typeof obj.diagram !== 'object' || obj.diagram === null || Array.isArray(obj.diagram)) {
    return { ok: false, error: 'shape', reason: 'missing diagram' }
  }
  return { ok: true, diagram: obj.diagram, creditName }
}

export function parseReportBody(raw: unknown): { ok: true; targetType: 'page' | 'review'; reason: string; details?: string } | { ok: false } {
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
