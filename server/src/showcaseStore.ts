import type { ShareDb } from './shareDb.ts'
import { cleanShowcaseText } from './showcaseText.ts'
import {
  SHOWCASE_COLLECTIONS,
  SHOWCASE_LIST_LIMIT,
  SHOWCASE_OPEN_SHARDS,
  SHOWCASE_REPORTS_LIMIT,
  SHOWCASE_REPORT_DETAILS_MAX,
  SHOWCASE_REPORT_REASON_MAX,
  SHOWCASE_SUBDOCS,
  SHOWCASE_SVG_VERSION,
  asBytes,
  asOpenReport,
  asPageRecord,
  checkLimitsFromState,
  resolvePublishLimits,
  showcasePayloadDigest,
  type ShowcaseModerationEntry,
  type ShowcasePageRecord,
  type ShowcaseReport,
  type ShowcaseStore,
} from './showcaseTypes.ts'

export * from './showcaseTypes.ts'

/*
 * Firestore-backed store for public showcase pages, account suspension state,
 * sharded open counters, anonymous reports, and the moderation log. Keeps all
 * data behind explicit state checks so hidden, withdrawn, and suspended pages
 * are never served.
 *
 * Hide vs. withdraw retention:
 * - Withdraw permanently removes `payload/current` and `card/current`, scrubs
 *   `title` and `authorName` to `""`, and sets `state: 'withdrawn'` in one
 *   transaction. Ownership, state, dates, counters, and moderation logs remain.
 * - Hide sets `state: 'hidden'` while retaining `payload/current` and
 *   `card/current` behind the `state === 'visible'` read check so
 *   `POST /showcase/pages/<id>/show` can restore the page with its diagram.
 */

function newLogId(): string {
  return crypto.randomUUID()
}

function randomShard(): string {
  const byte = new Uint8Array(1)
  crypto.getRandomValues(byte)
  return `s${byte[0]! % SHOWCASE_OPEN_SHARDS}`
}

export function createShowcaseStore(db: ShareDb): ShowcaseStore {
  const pages = () => db.collection(SHOWCASE_COLLECTIONS.pages)
  const payloadDoc = (id: string) => db.collection(`${SHOWCASE_COLLECTIONS.pages}/${id}/${SHOWCASE_SUBDOCS.payload}`).doc(SHOWCASE_SUBDOCS.current)
  const cardDoc = (id: string) => db.collection(`${SHOWCASE_COLLECTIONS.pages}/${id}/${SHOWCASE_SUBDOCS.card}`).doc(SHOWCASE_SUBDOCS.current)
  const countersCollection = (id: string) => db.collection(`${SHOWCASE_COLLECTIONS.pages}/${id}/${SHOWCASE_SUBDOCS.counters}`)
  const accountDoc = (uid: string) => db.collection(SHOWCASE_COLLECTIONS.accounts).doc(uid)
  const logDoc = (id: string) => db.collection(SHOWCASE_COLLECTIONS.moderationLog).doc(id)

  async function readVisiblePage(id: string): Promise<ShowcasePageRecord | null> {
    const pageSnap = await pages().doc(id).get()
    const raw = pageSnap.exists ? pageSnap.data?.() : undefined
    if (!raw) return null
    const page = asPageRecord(id, raw)
    return page && page.state === 'visible' ? page : null
  }

  async function readShardedOpens(id: string): Promise<number> {
    const col = countersCollection(id)
    if (col.sum) return col.sum('opens')
    const snap = await col.get()
    let total = 0
    for (const doc of snap.docs) {
      const value = doc.data().opens
      if (typeof value === 'number' && Number.isFinite(value) && value > 0) total += value
    }
    return total
  }

  return {
    async readPublicPage(id) {
      const page = await readVisiblePage(id)
      if (!page) return null
      // Lock-free checks avoid read contention on popular pages during an emergency takedown.
      const [accountSnap, payloadSnap] = await Promise.all([accountDoc(page.ownerUid).get(), payloadDoc(id).get()])
      if (accountSnap.exists && accountSnap.data?.()?.suspended === true) return null
      // Require payload doc existence even for stockCard pages so a read racing with withdraw never returns 200 after payload deletion.
      if (!payloadSnap.exists) return null
      const payloadData = payloadSnap.data?.()
      const payloadText = typeof payloadData?.text === 'string' ? payloadData.text : null
      if (payloadText === null && page.stockCard !== true) return null
      const inlineSvg =
        typeof payloadData?.svg === 'string' &&
        payloadData.svg !== '' &&
        payloadText !== null &&
        payloadData.textDigest === showcasePayloadDigest(payloadText) &&
        payloadData.svgVersion === SHOWCASE_SVG_VERSION
          ? payloadData.svg
          : null
      return { page, payloadText, inlineSvg, svgVersion: inlineSvg ? SHOWCASE_SVG_VERSION : null }
    },

    async readPublicCard(id) {
      const page = await readVisiblePage(id)
      if (!page) return null
      const [accountSnap, cardSnap] = await Promise.all([accountDoc(page.ownerUid).get(), cardDoc(id).get()])
      if (accountSnap.exists && accountSnap.data?.()?.suspended === true) return null
      const cardData = cardSnap.exists ? cardSnap.data?.() : undefined
      return cardData ? asBytes(cardData.png) : null
    },

    async checkPublishEligibility(uid, day, limits) {
      const resolved = resolvePublishLimits(limits)
      const [accountSnap, ownedSnap] = await Promise.all([
        accountDoc(uid).get(),
        pages().select('state').where('ownerUid', '==', uid).get(),
      ])
      const visibleCount = ownedSnap.docs.filter((doc) => doc.data().state === 'visible').length
      const check = checkLimitsFromState(accountSnap.exists ? accountSnap.data?.() : undefined, visibleCount, day, resolved)
      return check.ok ? { ok: true } : check
    },

    publishPage(input, limits) {
      const resolved = resolvePublishLimits(limits)
      const pageRef = pages().doc(input.id)
      const payloadRef = payloadDoc(input.id)
      const cardRef = cardDoc(input.id)
      const accountRef = accountDoc(input.ownerUid)
      const ownedQuery = pages().select('state').where('ownerUid', '==', input.ownerUid)
      return db.runTransaction(async (tx) => {
        const [existingSnap, accountSnap, ownedSnap] = await Promise.all([
          tx.get(pageRef),
          tx.get(accountRef),
          tx.get(ownedQuery),
        ])
        if (existingSnap.exists) return { ok: false, reason: 'collision' }
        const visibleCount = ownedSnap.docs.filter((doc) => doc.data().state === 'visible').length
        const check = checkLimitsFromState(accountSnap.exists ? accountSnap.data?.() : undefined, visibleCount, input.day, resolved)
        if (!check.ok) return check

        const record: ShowcasePageRecord = {
          id: input.id,
          ownerUid: input.ownerUid,
          authorName: input.authorName,
          title: input.title,
          licence: input.licence,
          state: 'visible',
          ...(input.stockCard ? { stockCard: true } : {}),
          createdAt: input.at,
          updatedAt: input.at,
          opens: 0,
        }
        const { id: _ignored, ...storedRecord } = record
        await tx.set(pageRef, storedRecord)
        const payloadRecord: Record<string, unknown> = { text: input.payloadText }
        if (input.inlineSvg !== null && input.inlineSvg !== '') {
          payloadRecord.svg = input.inlineSvg
          payloadRecord.textDigest = showcasePayloadDigest(input.payloadText)
          payloadRecord.svgVersion = SHOWCASE_SVG_VERSION
        }
        await tx.set(payloadRef, payloadRecord)
        await tx.set(cardRef, { png: input.cardPng })
        if (accountSnap.exists) {
          tx.update(accountRef, { publishDay: input.day, publishedToday: check.nextCount })
        } else {
          await tx.set(accountRef, { publishDay: input.day, publishedToday: check.nextCount })
        }
        return { ok: true, page: record }
      })
    },

    withdrawPage(id, ownerUid, at) {
      const pageRef = pages().doc(id)
      const payloadRef = payloadDoc(id)
      const cardRef = cardDoc(id)
      return db.runTransaction(async (tx) => {
        const snap = await tx.get(pageRef)
        const raw = snap.exists ? snap.data?.() : undefined
        if (!raw) return { ok: false, reason: 'missing' }
        const page = asPageRecord(id, raw)
        if (!page) return { ok: false, reason: 'missing' }
        // Return 404 (missing) instead of 403 when a non-owner tries to delete a hidden or withdrawn page.
        if (page.ownerUid !== ownerUid) {
          return { ok: false, reason: page.state === 'visible' ? 'forbidden' : 'missing' }
        }
        tx.update(pageRef, {
          state: 'withdrawn',
          title: '',
          authorName: '',
          withdrawnAt: page.state === 'withdrawn' && page.withdrawnAt ? page.withdrawnAt : at,
          updatedAt: at,
          hiddenBySuspension: db.deleteField,
        })
        await tx.delete(payloadRef)
        await tx.delete(cardRef)
        return { ok: true, state: 'withdrawn' }
      })
    },

    async recordOpen(id) {
      // Lock-free visibility check and sharded atomic increment keep `/opened` completely off `showcasePages/{id}` write locks.
      const page = await readVisiblePage(id)
      if (!page) return { ok: false }
      const accountSnap = await accountDoc(page.ownerUid).get()
      if (accountSnap.exists && accountSnap.data?.()?.suspended === true) return { ok: false }
      const shardRef = countersCollection(id).doc(randomShard())
      if (db.increment) {
        await shardRef.set({ opens: db.increment(1) }, { merge: true })
      } else {
        await db.runTransaction(async (tx) => {
          const snap = await tx.get(shardRef)
          const rawOpens = snap.data?.()?.opens
          const current = typeof rawOpens === 'number' ? rawOpens : 0
          await tx.set(shardRef, { opens: current + 1 })
        })
      }
      return { ok: true }
    },

    createReport(input) {
      const pageRef = pages().doc(input.targetId)
      return db.runTransaction(async (tx) => {
        const pageSnap = await tx.get(pageRef)
        const raw = pageSnap.exists ? pageSnap.data?.() : undefined
        if (!raw) return { ok: false, reason: 'unavailable' }
        const page = asPageRecord(input.targetId, raw)
        if (!page || page.state !== 'visible') return { ok: false, reason: 'unavailable' }
        const accountSnap = await tx.get(accountDoc(page.ownerUid))
        if (accountSnap.exists && accountSnap.data?.()?.suspended === true) return { ok: false, reason: 'unavailable' }
        const doc: Record<string, unknown> = {
          targetId: input.targetId,
          targetType: input.targetType,
          reason: cleanShowcaseText(input.reason, SHOWCASE_REPORT_REASON_MAX),
          createdAt: input.at,
          status: 'open',
        }
        if (input.details !== undefined && input.details !== '') {
          doc.details = cleanShowcaseText(input.details, SHOWCASE_REPORT_DETAILS_MAX)
        }
        await tx.set(db.collection(SHOWCASE_COLLECTIONS.reports).doc(newLogId()), doc)
        return { ok: true }
      })
    },

    async listAuthorPages(ownerUid) {
      const snap = await pages().where('ownerUid', '==', ownerUid).get()
      const rows: ShowcasePageRecord[] = []
      for (const doc of snap.docs) {
        const record = asPageRecord(doc.id, doc.data())
        if (record) rows.push(record)
      }
      // Keep non-withdrawn (visible/hidden) pages before withdrawn pages so live pages can never drop off behind 200 withdrawn ones.
      const byPriorityThenNewest = (a: ShowcasePageRecord, b: ShowcasePageRecord) => {
        const aWithdrawn = a.state === 'withdrawn' ? 1 : 0
        const bWithdrawn = b.state === 'withdrawn' ? 1 : 0
        if (aWithdrawn !== bWithdrawn) return aWithdrawn - bWithdrawn
        return a.createdAt > b.createdAt ? -1 : a.createdAt < b.createdAt ? 1 : 0
      }
      const listed = rows.sort(byPriorityThenNewest).slice(0, SHOWCASE_LIST_LIMIT)
      // Skip counter reads for withdrawn pages and use server-side sum() aggregation for live/hidden pages.
      const shardCounts = await Promise.all(listed.map((row) => (row.state === 'withdrawn' ? Promise.resolve(0) : readShardedOpens(row.id))))
      return listed.map((row, index) => ({ ...row, opens: row.opens + shardCounts[index]! }))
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
        tx.update(pageRef, { state: 'hidden', hiddenAt: at, updatedAt: at, hiddenBySuspension: db.deleteField })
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
        tx.update(pageRef, { state: 'visible', updatedAt: at, hiddenAt: db.deleteField, hiddenBySuspension: db.deleteField })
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
        if (accountSnap.exists) tx.update(accountRef, { suspended: true, suspendedAt: at })
        else await tx.set(accountRef, { suspended: true, suspendedAt: at })
        for (const doc of toHide) {
          tx.update(pages().doc(doc.id), { state: 'hidden', hiddenBySuspension: true, hiddenAt: at, updatedAt: at })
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
        const toRestore = ownedSnap.docs.filter((doc) => doc.data().state === 'hidden' && doc.data().hiddenBySuspension === true)
        if (accountSnap.exists) tx.update(accountRef, { suspended: false, restoredAt: at })
        else await tx.set(accountRef, { suspended: false, restoredAt: at })
        for (const doc of toRestore) {
          tx.update(pages().doc(doc.id), { state: 'visible', updatedAt: at, hiddenBySuspension: db.deleteField, hiddenAt: db.deleteField })
        }
        const entry: ShowcaseModerationEntry = { action: 'restore', targetKind: 'account', targetId: uid, moderatorUid, at }
        await tx.set(logDoc(newLogId()), entry)
        return { restoredPages: toRestore.length }
      })
    },

    async openReports() {
      const snap = await db
        .collection(SHOWCASE_COLLECTIONS.reports)
        .where('status', '==', 'open')
        .orderBy('createdAt', 'desc')
        .limit(SHOWCASE_REPORTS_LIMIT)
        .get()
      const rows: ShowcaseReport[] = []
      for (const doc of snap.docs) {
        const report = asOpenReport(doc.id, doc.data())
        if (report) rows.push(report)
      }
      return rows
    },
  }
}
