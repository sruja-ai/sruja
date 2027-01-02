import type { PublicLicence } from '../../src/io/publicDiagramFormat.ts'
import type { ShareDb } from './shareDb.ts'
import { when } from './shareDocs.ts'

/*
 * Firestore-backed store for public showcase pages, account suspension state,
 * anonymous reports, and the moderation log. Keeps all data behind explicit
 * state checks so hidden, withdrawn, and suspended pages are never served.
 *
 * Hide vs. withdraw retention:
 * - Withdraw (endpoint added in #1495) permanently removes `payload/current`
 *   and `card/current` and sets `state: 'withdrawn'`.
 * - Hide sets `state: 'hidden'` while retaining `payload/current` and
 *   `card/current` behind the `state === 'visible'` read check so
 *   `POST /showcase/pages/<id>/show` can restore the page with its diagram.
 */

export type ShowcasePageState = 'visible' | 'hidden' | 'withdrawn'

export type ShowcasePageRecord = {
  id: string
  ownerUid: string
  authorName: string
  title: string
  licence: PublicLicence
  state: ShowcasePageState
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

export type ShowcasePageChangeOutcome =
  | { ok: true; state: 'hidden' | 'visible' }
  | { ok: false; reason: 'missing' | 'withdrawn' | 'missing-payload' }

export type ShowcaseStore = {
  readPublicPage(id: string): Promise<ShowcasePublicRead | null>
  readPublicCard(id: string): Promise<Uint8Array<ArrayBuffer> | null>
  hidePage(id: string, moderatorUid: string, at: string): Promise<ShowcasePageChangeOutcome>
  showPage(id: string, moderatorUid: string, at: string): Promise<ShowcasePageChangeOutcome>
  suspendAccount(uid: string, moderatorUid: string, at: string): Promise<{ hiddenPages: number }>
  restoreAccount(uid: string, moderatorUid: string, at: string): Promise<{ restoredPages: number }>
  openReports(): Promise<ShowcaseReport[]>
}

export const SHOWCASE_REPORTS_LIMIT = 100
export const SHOWCASE_REPORT_DETAILS_MAX = 1000

export const SHOWCASE_COLLECTIONS = {
  pages: 'showcasePages',
  accounts: 'showcaseAccounts',
  reports: 'showcaseReports',
  moderationLog: 'showcaseModerationLog',
} as const

export const SHOWCASE_SUBDOCS = {
  payload: 'payload',
  card: 'card',
  current: 'current',
} as const

function isoTime(value: unknown): string {
  if (typeof value === 'string') return value
  const date = when(value)
  return Number.isNaN(date.getTime()) ? '' : date.toISOString()
}

function asPageRecord(id: string, data: Record<string, unknown>): ShowcasePageRecord | null {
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

function asBytes(value: unknown): Uint8Array<ArrayBuffer> | null {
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

function asOpenReport(id: string, data: Record<string, unknown>): ShowcaseReport | null {
  if (data.status !== 'open') return null
  if (typeof data.targetId !== 'string' || typeof data.reason !== 'string') return null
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
    reason: data.reason,
    ...(details !== undefined ? { details } : {}),
    createdAt: isoTime(data.createdAt),
    status: 'open',
  }
}

function newLogId(): string {
  return crypto.randomUUID()
}

export function createShowcaseStore(db: ShareDb): ShowcaseStore {
  const pages = () => db.collection(SHOWCASE_COLLECTIONS.pages)
  const payloadDoc = (id: string) => db.collection(`${SHOWCASE_COLLECTIONS.pages}/${id}/${SHOWCASE_SUBDOCS.payload}`).doc(SHOWCASE_SUBDOCS.current)
  const cardDoc = (id: string) => db.collection(`${SHOWCASE_COLLECTIONS.pages}/${id}/${SHOWCASE_SUBDOCS.card}`).doc(SHOWCASE_SUBDOCS.current)
  const accountDoc = (uid: string) => db.collection(SHOWCASE_COLLECTIONS.accounts).doc(uid)
  const logDoc = (id: string) => db.collection(SHOWCASE_COLLECTIONS.moderationLog).doc(id)

  async function readVisiblePageAndCheckAccount(id: string) {
    const pageSnap = await pages().doc(id).get()
    const raw = pageSnap.exists ? pageSnap.data?.() : undefined
    if (!raw) return null
    const page = asPageRecord(id, raw)
    if (!page || page.state !== 'visible') return null
    return page
  }

  return {
    async readPublicPage(id) {
      const page = await readVisiblePageAndCheckAccount(id)
      if (!page) return null
      // Lock-free checks avoid read contention on popular pages during an emergency takedown.
      const [accountSnap, payloadSnap] = await Promise.all([accountDoc(page.ownerUid).get(), payloadDoc(id).get()])
      if (accountSnap.exists && accountSnap.data?.()?.suspended === true) return null
      const payloadData = payloadSnap.exists ? payloadSnap.data?.() : undefined
      const payloadText = typeof payloadData?.text === 'string' ? payloadData.text : null
      if (payloadText === null && page.stockCard !== true) return null
      return { page, payloadText }
    },

    async readPublicCard(id) {
      const page = await readVisiblePageAndCheckAccount(id)
      if (!page) return null
      const [accountSnap, cardSnap] = await Promise.all([accountDoc(page.ownerUid).get(), cardDoc(id).get()])
      if (accountSnap.exists && accountSnap.data?.()?.suspended === true) return null
      const cardData = cardSnap.exists ? cardSnap.data?.() : undefined
      return cardData ? asBytes(cardData.png) : null
    },

    hidePage(id, moderatorUid, at) {
      const pageRef = pages().doc(id)
      return db.runTransaction(async (tx) => {
        const snap = await tx.get(pageRef)
        const raw = snap.exists ? snap.data?.() : undefined
        if (!raw) return { ok: false, reason: 'missing' }
        const page = asPageRecord(id, raw)
        if (!page) return { ok: false, reason: 'missing' }
        if (page.state === 'withdrawn') return { ok: false, reason: 'withdrawn' }
        // Clear hiddenBySuspension so an explicit hide stays hidden after an account restore.
        tx.update(pageRef, {
          state: 'hidden',
          hiddenAt: at,
          updatedAt: at,
          hiddenBySuspension: db.deleteField,
        })
        const entry: ShowcaseModerationEntry = { action: 'hide', targetKind: 'page', targetId: id, moderatorUid, at }
        await tx.set(logDoc(newLogId()), entry)
        return { ok: true, state: 'hidden' }
      })
    },

    showPage(id, moderatorUid, at) {
      const pageRef = pages().doc(id)
      const payloadRef = payloadDoc(id)
      return db.runTransaction(async (tx) => {
        const [snap, payloadSnap] = await Promise.all([tx.get(pageRef), tx.get(payloadRef)])
        const raw = snap.exists ? snap.data?.() : undefined
        if (!raw) return { ok: false, reason: 'missing' }
        const page = asPageRecord(id, raw)
        if (!page) return { ok: false, reason: 'missing' }
        if (page.state === 'withdrawn') return { ok: false, reason: 'withdrawn' }
        const hasPayload = payloadSnap.exists && typeof payloadSnap.data?.()?.text === 'string'
        if (!hasPayload && page.stockCard !== true) return { ok: false, reason: 'missing-payload' }
        tx.update(pageRef, {
          state: 'visible',
          updatedAt: at,
          hiddenAt: db.deleteField,
          hiddenBySuspension: db.deleteField,
        })
        const entry: ShowcaseModerationEntry = { action: 'show', targetKind: 'page', targetId: id, moderatorUid, at }
        await tx.set(logDoc(newLogId()), entry)
        return { ok: true, state: 'visible' }
      })
    },

    suspendAccount(uid, moderatorUid, at) {
      const accountRef = accountDoc(uid)
      const ownedQuery = pages().select('state', 'hiddenBySuspension').where('ownerUid', '==', uid)
      return db.runTransaction(async (tx) => {
        const [accountSnap, ownedSnap] = await Promise.all([tx.get(accountRef), tx.get(ownedQuery)])
        const toHide = ownedSnap.docs.filter((doc) => doc.data().state === 'visible')
        // Preserve unrelated account fields (such as publish counts or terms acceptance).
        if (accountSnap.exists) tx.update(accountRef, { suspended: true, suspendedAt: at })
        else await tx.set(accountRef, { suspended: true, suspendedAt: at })
        for (const doc of toHide) {
          tx.update(pages().doc(doc.id), {
            state: 'hidden',
            hiddenBySuspension: true,
            hiddenAt: at,
            updatedAt: at,
          })
        }
        const entry: ShowcaseModerationEntry = { action: 'suspend', targetKind: 'account', targetId: uid, moderatorUid, at }
        await tx.set(logDoc(newLogId()), entry)
        return { hiddenPages: toHide.length }
      })
    },

    restoreAccount(uid, moderatorUid, at) {
      const accountRef = accountDoc(uid)
      const ownedQuery = pages().select('state', 'hiddenBySuspension').where('ownerUid', '==', uid)
      return db.runTransaction(async (tx) => {
        const [accountSnap, ownedSnap] = await Promise.all([tx.get(accountRef), tx.get(ownedQuery)])
        const toRestore = ownedSnap.docs.filter((doc) => {
          const data = doc.data()
          return data.state === 'hidden' && data.hiddenBySuspension === true
        })
        if (accountSnap.exists) tx.update(accountRef, { suspended: false, restoredAt: at })
        else await tx.set(accountRef, { suspended: false, restoredAt: at })
        for (const doc of toRestore) {
          tx.update(pages().doc(doc.id), {
            state: 'visible',
            updatedAt: at,
            hiddenBySuspension: db.deleteField,
            hiddenAt: db.deleteField,
          })
        }
        const entry: ShowcaseModerationEntry = { action: 'restore', targetKind: 'account', targetId: uid, moderatorUid, at }
        await tx.set(logDoc(newLogId()), entry)
        return { restoredPages: toRestore.length }
      })
    },

    async openReports() {
      const snap = await db.collection(SHOWCASE_COLLECTIONS.reports).where('status', '==', 'open').get()
      const rows: ShowcaseReport[] = []
      for (const doc of snap.docs) {
        const report = asOpenReport(doc.id, doc.data())
        if (report) rows.push(report)
      }
      // Sort in Sruja code so no composite Firestore index is required and ISO/Timestamp values compare consistently.
      return rows
        .sort((a, b) => (a.createdAt > b.createdAt ? -1 : a.createdAt < b.createdAt ? 1 : 0))
        .slice(0, SHOWCASE_REPORTS_LIMIT)
    },
  }
}
