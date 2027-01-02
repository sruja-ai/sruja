import type { PublicLicence } from '../../src/io/publicDiagramFormat.ts'
import { when } from './shareDocs.ts'
import { cleanShowcaseText } from './showcaseText.ts'

/*
 * Shared types, constants, and document parsers for the showcase store.
 * Kept separate from `showcaseStore.ts` so both files stay focused and concise.
 */

export type ShowcasePageState = 'visible' | 'hidden' | 'withdrawn'

export type ShowcasePageRecord = {
  id: string
  ownerUid: string
  authorName: string
  title: string
  licence: PublicLicence
  state: ShowcasePageState
  /** True when `card.png` fell back to stock or bare. Does not hide the page inline SVG when a valid diagram exists. */
  stockCard?: boolean
  hiddenBySuspension?: boolean
  createdAt: string
  updatedAt: string
  hiddenAt?: string
  withdrawnAt?: string
  opens: number
}

export type ShowcasePublicRead = {
  page: ShowcasePageRecord
  payloadText: string | null
  /** Pre-rendered inline SVG stored at publish time when matching `payloadText` and `SHOWCASE_SVG_VERSION`. */
  inlineSvg?: string | null
  /** Renderer version associated with `inlineSvg`, if returned. */
  svgVersion?: number | null
}

export type ShowcaseReport = {
  id: string
  targetId: string
  targetType: 'page' | 'review'
  reason: string
  details?: string
  createdAt: string
  status: 'open' | 'closed'
}

export type ShowcaseModerationAction = 'hide' | 'show' | 'suspend' | 'restore'

export type ShowcaseModerationEntry = {
  action: ShowcaseModerationAction
  targetKind: 'page' | 'account'
  targetId: string
  moderatorUid: string
  at: string
}

export type ShowcasePublishLimits = {
  dailyPublishes?: number
  livePages?: number
}

export type ShowcaseEligibility =
  | { ok: true }
  | { ok: false; reason: 'suspended' | 'daily-limit' | 'live-limit' }

export type ShowcasePublishInput = {
  id: string
  ownerUid: string
  authorName: string
  title: string
  licence: PublicLicence
  payloadText: string
  inlineSvg: string | null
  cardPng: Uint8Array<ArrayBuffer>
  stockCard: boolean
  at: string
  day: string
}

export type ShowcasePublishOutcome =
  | { ok: true; page: ShowcasePageRecord }
  | { ok: false; reason: 'suspended' | 'daily-limit' | 'live-limit' | 'collision' }

export type ShowcaseWithdrawOutcome =
  | { ok: true; state: 'withdrawn' }
  | { ok: false; reason: 'missing' | 'forbidden' }

export type ShowcaseCreateReportInput = {
  targetId: string
  targetType: 'page' | 'review'
  reason: string
  details?: string
  at: string
}

export type ShowcasePageChangeOutcome =
  | { ok: true; state: 'hidden' | 'visible' }
  | { ok: false; reason: 'missing' | 'withdrawn' | 'missing-payload' }

export type ShowcaseStore = {
  readPublicPage(id: string): Promise<ShowcasePublicRead | null>
  readPublicCard(id: string): Promise<Uint8Array<ArrayBuffer> | null>
  checkPublishEligibility(uid: string, day: string, limits?: ShowcasePublishLimits): Promise<ShowcaseEligibility>
  publishPage(input: ShowcasePublishInput, limits?: ShowcasePublishLimits): Promise<ShowcasePublishOutcome>
  withdrawPage(id: string, ownerUid: string, at: string): Promise<ShowcaseWithdrawOutcome>
  recordOpen(id: string): Promise<{ ok: true } | { ok: false }>
  createReport(input: ShowcaseCreateReportInput): Promise<{ ok: true } | { ok: false; reason: 'unavailable' }>
  listAuthorPages(ownerUid: string): Promise<ShowcasePageRecord[]>
  hidePage(id: string, moderatorUid: string, at: string): Promise<ShowcasePageChangeOutcome>
  showPage(id: string, moderatorUid: string, at: string): Promise<ShowcasePageChangeOutcome>
  suspendAccount(uid: string, moderatorUid: string, at: string): Promise<{ hiddenPages: number }>
  restoreAccount(uid: string, moderatorUid: string, at: string): Promise<{ restoredPages: number }>
  openReports(): Promise<ShowcaseReport[]>
}

export const SHOWCASE_REPORTS_LIMIT = 100
export const SHOWCASE_REPORT_REASON_MAX = 80
export const SHOWCASE_REPORT_DETAILS_MAX = 1000
export const SHOWCASE_DAILY_PUBLISH_LIMIT = 10
export const SHOWCASE_MAX_LIVE_PAGES = 50
export const SHOWCASE_LIST_LIMIT = 200
/** Number of sharded open-counter documents per page so concurrent `/opened` hits never contend on `showcasePages/{id}`. */
export const SHOWCASE_OPEN_SHARDS = 16
/** Upper bound on pre-rendered SVG stored alongside payload text (keeps doc comfortably below Firestore's 1 MiB cap). */
export const SHOWCASE_STORED_SVG_MAX_BYTES = 550 * 1024
/** Bumped whenever inline SVG rendering changes so stale stored SVGs re-render from the authoritative validated JSON payload. */
export const SHOWCASE_SVG_VERSION = 2

export const SHOWCASE_COLLECTIONS = {
  pages: 'showcasePages',
  accounts: 'showcaseAccounts',
  reports: 'showcaseReports',
  moderationLog: 'showcaseModerationLog',
} as const

export const SHOWCASE_SUBDOCS = {
  payload: 'payload',
  card: 'card',
  counters: 'counters',
  current: 'current',
} as const

/** Fast non-cryptographic digest so cached HTML and stored inline SVG stay tied to payload text. */
export function showcasePayloadDigest(text: string | null): string {
  if (text === null) return 'none'
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return `${text.length}:${(hash >>> 0).toString(16)}`
}

export function isoTime(value: unknown): string {
  if (typeof value === 'string') return value
  const date = when(value)
  return Number.isNaN(date.getTime()) ? '' : date.toISOString()
}

export function asPageRecord(id: string, data: Record<string, unknown>): ShowcasePageRecord | null {
  const { ownerUid, authorName, title, licence, state } = data
  if (typeof ownerUid !== 'string' || typeof title !== 'string') return null
  if (state !== 'visible' && state !== 'hidden' && state !== 'withdrawn') return null
  if (licence !== 'CC-BY-4.0' && licence !== 'CC0-1.0') return null
  return {
    id,
    ownerUid,
    authorName: typeof authorName === 'string' ? authorName : '',
    title,
    licence,
    state,
    ...(data.stockCard === true ? { stockCard: true } : {}),
    ...(data.hiddenBySuspension === true ? { hiddenBySuspension: true } : {}),
    createdAt: isoTime(data.createdAt),
    updatedAt: isoTime(data.updatedAt),
    ...(data.hiddenAt !== undefined ? { hiddenAt: isoTime(data.hiddenAt) } : {}),
    ...(data.withdrawnAt !== undefined ? { withdrawnAt: isoTime(data.withdrawnAt) } : {}),
    opens: typeof data.opens === 'number' && Number.isFinite(data.opens) ? data.opens : 0,
  }
}

export function asBytes(value: unknown): Uint8Array<ArrayBuffer> | null {
  if (value instanceof Uint8Array) {
    if (value.byteLength === 0) return null
    const copy = new Uint8Array(new ArrayBuffer(value.byteLength))
    copy.set(value)
    return copy
  }
  if (typeof value === 'string' && value.length > 0) {
    try {
      const binary = atob(value)
      if (binary.length === 0) return null
      const copy = new Uint8Array(new ArrayBuffer(binary.length))
      for (let i = 0; i < binary.length; i += 1) copy[i] = binary.charCodeAt(i)
      return copy
    } catch {
      return null
    }
  }
  return null
}

export function asOpenReport(id: string, data: Record<string, unknown>): ShowcaseReport | null {
  if (data.status !== 'open') return null
  if (typeof data.targetId !== 'string' || typeof data.reason !== 'string') return null
  const reason = cleanShowcaseText(data.reason, SHOWCASE_REPORT_REASON_MAX)
  if (reason === '') return null
  const targetType = data.targetType === 'review' ? 'review' : 'page'
  const details =
    typeof data.details === 'string' && data.details !== ''
      ? [...data.details].slice(0, SHOWCASE_REPORT_DETAILS_MAX).join('')
      : undefined
  // Only copy safe report fields; never forward any reporter identity or address.
  return {
    id,
    targetId: data.targetId,
    targetType,
    reason,
    ...(details !== undefined ? { details } : {}),
    createdAt: isoTime(data.createdAt),
    status: 'open',
  }
}

export function resolvePublishLimits(limits?: ShowcasePublishLimits): { dailyPublishes: number; livePages: number } {
  const daily = limits?.dailyPublishes
  const live = limits?.livePages
  return {
    dailyPublishes: typeof daily === 'number' && Number.isInteger(daily) && daily > 0 ? daily : SHOWCASE_DAILY_PUBLISH_LIMIT,
    livePages: typeof live === 'number' && Number.isInteger(live) && live > 0 ? live : SHOWCASE_MAX_LIVE_PAGES,
  }
}

export function checkLimitsFromState(
  accountData: Record<string, unknown> | undefined,
  visibleCount: number,
  day: string,
  limits: { dailyPublishes: number; livePages: number },
): { ok: true; nextCount: number } | { ok: false; reason: 'suspended' | 'daily-limit' | 'live-limit' } {
  if (accountData?.suspended === true) return { ok: false, reason: 'suspended' }
  const prevDay = typeof accountData?.publishDay === 'string' ? accountData.publishDay : ''
  const rawCount = accountData?.publishedToday
  const prevCount = prevDay === day && typeof rawCount === 'number' && Number.isFinite(rawCount) && rawCount > 0 ? Math.floor(rawCount) : 0
  if (prevCount >= limits.dailyPublishes) return { ok: false, reason: 'daily-limit' }
  if (visibleCount >= limits.livePages) return { ok: false, reason: 'live-limit' }
  return { ok: true, nextCount: prevCount + 1 }
}
