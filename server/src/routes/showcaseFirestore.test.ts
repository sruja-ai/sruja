import { Firestore } from '@google-cloud/firestore'
import { expect, it } from 'vitest'
import { PROOF_HEADER } from '../../../src/io/shareProtocol.ts'
import { copyOf } from '../card/fixtures.ts'
import { firestoreShareDb } from '../firestoreShareDb.ts'
import type { Who } from '../http.ts'
import { answer, type Env } from '../service.ts'
import { renderShowcaseErrorPage, renderShowcaseInlineSvg, renderShowcasePage } from '../showcasePage.ts'
import { SHOWCASE_COLLECTIONS, SHOWCASE_SUBDOCS, createShowcaseStore } from '../showcaseStore.ts'
import { SHOWCASE_CSP, createShowcaseReadBound, parseShowcaseModerators } from './showcase.ts'

const NOW = Date.UTC(2027, 0, 2, 12, 0, 0)
const MOD_UID = 'emu-mod-1'
const AUTHOR_UID = `emu-author-${crypto.randomUUID().slice(0, 8)}`
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9, 8, 7, 6])

const randomPageId = () => crypto.randomUUID().replaceAll('-', '').slice(0, 16)

it.runIf(process.env.FIRESTORE_EMULATOR_HOST)(
  'serves, hides, restores, suspends, and lists open reports against the Firestore emulator',
  async () => {
    const db = new Firestore({ projectId: 'sruja-share-test' })
    const shareDb = firestoreShareDb(db)
    const store = createShowcaseStore(shareDb)
    const visibleId = randomPageId()
    const hiddenId = randomPageId()
    const withdrawnId = randomPageId()
    const reportOldId = `emu-report-old-${crypto.randomUUID().slice(0, 8)}`
    const reportNewId = `emu-report-new-${crypto.randomUUID().slice(0, 8)}`
    const reportClosedId = `emu-report-closed-${crypto.randomUUID().slice(0, 8)}`
    const diagram = copyOf({ title: 'Emulator Diagram' })

    const env: Env = {
      SHARES: { head: async () => null, get: async () => null, put: async () => {}, delete: async () => {} },
      ALLOWED_ORIGINS: 'https://app.sruja.ai',
      clientAddress: () => '192.0.2.1',
      SHOWCASE: {
        enabled: true,
        store,
        moderators: parseShowcaseModerators(MOD_UID),
        readBound: createShowcaseReadBound(16),
        renderPage: renderShowcasePage,
        renderInlineSvg: renderShowcaseInlineSvg,
        renderErrorPage: renderShowcaseErrorPage,
      },
    }

    const whoFor = (uid: string): Who => ({
      uid,
      email: `${uid}@example.org`,
      emailVerified: true,
      hd: 'example.org',
      authTime: NOW / 1000,
      signInProvider: 'google.com',
    })

    const call = (path: string, method = 'GET', uid: string | null = null) => {
      const headers = new Headers()
      if (uid) headers.set('Authorization', `Bearer ${uid}`)
      return answer(
        new Request(`https://share.internal${path}`, { method, headers }),
        { ...env, verifyFirebase: async () => (uid ? whoFor(uid) : null) },
        () => NOW,
      )
    }

    const seed = async (id: string, state: 'visible' | 'hidden' | 'withdrawn') => {
      await db.collection(SHOWCASE_COLLECTIONS.pages).doc(id).set({
        ownerUid: AUTHOR_UID,
        authorName: 'Ada Emulator',
        title: `Page ${id}`,
        licence: 'CC-BY-4.0',
        state,
        createdAt: new Date(NOW).toISOString(),
        updatedAt: new Date(NOW).toISOString(),
        opens: 0,
      })
      if (state !== 'withdrawn') {
        await db.collection(`${SHOWCASE_COLLECTIONS.pages}/${id}/${SHOWCASE_SUBDOCS.payload}`).doc(SHOWCASE_SUBDOCS.current).set({
          text: JSON.stringify(diagram),
        })
        await db.collection(`${SHOWCASE_COLLECTIONS.pages}/${id}/${SHOWCASE_SUBDOCS.card}`).doc(SHOWCASE_SUBDOCS.current).set({
          png: PNG,
        })
      }
    }

    try {
      await seed(visibleId, 'visible')
      await seed(hiddenId, 'hidden')
      await seed(withdrawnId, 'withdrawn')
      await db.collection(SHOWCASE_COLLECTIONS.accounts).doc(AUTHOR_UID).set({
        publishedToday: 3,
        termsAcceptedAt: '2027-01-01T00:00:00.000Z',
      })
      await db.collection(SHOWCASE_COLLECTIONS.reports).doc(reportOldId).set({
        targetId: visibleId,
        targetType: 'page',
        reason: 'spam',
        createdAt: '2027-01-01T09:00:00.000Z',
        status: 'open',
      })
      await db.collection(SHOWCASE_COLLECTIONS.reports).doc(reportNewId).set({
        targetId: hiddenId,
        targetType: 'page',
        reason: 'abuse',
        createdAt: '2027-01-02T09:00:00.000Z',
        status: 'open',
      })
      await db.collection(SHOWCASE_COLLECTIONS.reports).doc(reportClosedId).set({
        targetId: withdrawnId,
        targetType: 'page',
        reason: 'other',
        createdAt: '2027-01-02T11:00:00.000Z',
        status: 'closed',
      })

      // Anonymous read succeeds for visible page & card with all three headers.
      const pageRes = await call(`/d/${visibleId}`)
      expect(pageRes.status).toBe(200)
      expect(pageRes.headers.get('Cache-Control')).toBe('no-store')
      expect(pageRes.headers.get('X-Robots-Tag')).toBe('noindex')
      expect(pageRes.headers.get('Referrer-Policy')).toBe('no-referrer')
      expect(pageRes.headers.get('Content-Security-Policy')).toBe(SHOWCASE_CSP)
      expect(await pageRes.text()).toContain('Orders API')

      const cardRes = await call(`/d/${visibleId}/card.png`)
      expect(cardRes.status).toBe(200)
      expect(Buffer.from(await cardRes.arrayBuffer()).equals(PNG)).toBe(true)

      // Hidden and withdrawn return 404.
      expect((await call(`/d/${hiddenId}`)).status).toBe(404)
      expect((await call(`/d/${withdrawnId}`)).status).toBe(404)

      // Non-moderator is refused.
      expect((await call(`/showcase/pages/${visibleId}/hide`, 'POST', 'not-mod')).status).toBe(403)
      expect((await call('/me/moderation/reports', 'GET', 'not-mod')).status).toBe(403)

      // Moderator hide & restore.
      expect((await call(`/showcase/pages/${visibleId}/hide`, 'POST', MOD_UID)).status).toBe(200)
      expect((await call(`/d/${visibleId}`)).status).toBe(404)
      expect((await call(`/showcase/pages/${visibleId}/show`, 'POST', MOD_UID)).status).toBe(200)
      expect((await call(`/d/${visibleId}`)).status).toBe(200)

      // Withdrawn cannot be restored.
      expect((await call(`/showcase/pages/${withdrawnId}/show`, 'POST', MOD_UID)).status).toBe(409)

      // Suspend hides only visible pages; restore brings back only suspension-hidden pages and preserves unrelated account fields.
      expect((await call(`/showcase/accounts/${AUTHOR_UID}/suspend`, 'POST', MOD_UID)).status).toBe(200)
      expect((await db.collection(SHOWCASE_COLLECTIONS.accounts).doc(AUTHOR_UID).get()).data()).toMatchObject({
        suspended: true,
        publishedToday: 3,
        termsAcceptedAt: '2027-01-01T00:00:00.000Z',
      })
      expect((await call(`/d/${visibleId}`)).status).toBe(404)
      expect((await call(`/d/${visibleId}/card.png`)).status).toBe(404)
      expect((await call(`/showcase/accounts/${AUTHOR_UID}/restore`, 'POST', MOD_UID)).status).toBe(200)
      expect((await db.collection(SHOWCASE_COLLECTIONS.accounts).doc(AUTHOR_UID).get()).data()).toMatchObject({
        suspended: false,
        publishedToday: 3,
        termsAcceptedAt: '2027-01-01T00:00:00.000Z',
      })
      expect((await call(`/d/${visibleId}`)).status).toBe(200)
      expect((await call(`/d/${hiddenId}`)).status).toBe(404)
      expect((await call(`/d/${withdrawnId}`)).status).toBe(404)

      // Open reports newest first, closed excluded.
      const reportsRes = await call('/me/moderation/reports', 'GET', MOD_UID)
      expect(reportsRes.status).toBe(200)
      const reports = ((await reportsRes.json()) as { reports: { id: string }[] }).reports.map((r) => r.id)
      expect(reports.indexOf(reportNewId)).toBeGreaterThanOrEqual(0)
      expect(reports.indexOf(reportOldId)).toBeGreaterThan(reports.indexOf(reportNewId))
      expect(reports).not.toContain(reportClosedId)
    } finally {
      for (const id of [visibleId, hiddenId, withdrawnId]) {
        await db.recursiveDelete(db.collection(SHOWCASE_COLLECTIONS.pages).doc(id))
      }
      await db.collection(SHOWCASE_COLLECTIONS.accounts).doc(AUTHOR_UID).delete()
      for (const id of [reportOldId, reportNewId, reportClosedId]) {
        await db.collection(SHOWCASE_COLLECTIONS.reports).doc(id).delete()
      }
      const logs = await db.collection(SHOWCASE_COLLECTIONS.moderationLog).where('targetId', 'in', [visibleId, AUTHOR_UID]).get()
      for (const doc of logs.docs) await doc.ref.delete()
      await db.terminate()
    }
  },
  30_000,
)

it.runIf(process.env.FIRESTORE_EMULATOR_HOST)(
  'publishes atomically, enforces limits, withdraws, copies, opens, and stores anonymous reports on Firestore emulator',
  async () => {
    const db = new Firestore({ projectId: 'sruja-share-test' })
    const shareDb = firestoreShareDb(db)
    const store = createShowcaseStore(shareDb)
    const authorUid = `emu-pub-${crypto.randomUUID().slice(0, 8)}`
    const otherUid = `emu-other-${crypto.randomUUID().slice(0, 8)}`
    const modUid = `emu-mod-${crypto.randomUUID().slice(0, 8)}`
    const png = new Uint8Array(new ArrayBuffer(16))
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const createdIds: string[] = []
    const reportIds: string[] = []

    const env: Env = {
      SHARES: { head: async () => null, get: async () => null, put: async () => {}, delete: async () => {} },
      ALLOWED_ORIGINS: 'https://app.sruja.ai',
      TURNSTILE_SITE_KEY: 'site',
      TURNSTILE_SECRET_KEY: 'secret',
      clientAddress: () => '198.51.100.12',
      SHOWCASE: {
        enabled: true,
        store,
        moderators: parseShowcaseModerators(modUid),
        readBound: createShowcaseReadBound(16),
        limits: { dailyPublishes: 2, livePages: 2 },
        drawCard: async () => ({ png, drawn: 'diagram', peakRssBytes: 1 }),
        bareCardPng: () => png,
        renderPage: renderShowcasePage,
        renderInlineSvg: renderShowcaseInlineSvg,
        renderErrorPage: renderShowcaseErrorPage,
      },
    }

    const whoFor = (uid: string, provider: 'google.com' | 'github.com' = 'google.com'): Who => ({
      uid,
      displayName: `User ${uid}`,
      email: `${uid}@example.org`,
      emailVerified: true,
      ...(provider === 'github.com' ? { personalGithub: true } : { personalGoogle: true }),
      authTime: NOW / 1000,
      signInProvider: provider,
    })

    const call = (path: string, init: { method?: string; who?: Who | null; body?: unknown; headers?: Record<string, string> } = {}) => {
      const headers = new Headers(init.headers)
      if (init.who) headers.set('Authorization', `Bearer ${init.who.uid}`)
      if (init.body !== undefined && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
      return answer(
        new Request(`https://share.internal${path}`, {
          method: init.method ?? 'GET',
          headers,
          body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
        }),
        { ...env, verifyFirebase: async () => init.who ?? null },
        () => NOW,
      )
    }

    const origFetch = globalThis.fetch
    globalThis.fetch = (async () => new Response(JSON.stringify({ success: true }), { status: 200 })) as typeof fetch

    try {
      const diagram = copyOf({ title: 'Emulator Publish' })
      const wrap = (creditName = 'Ada Emulator') => ({ diagram, creditConfirmed: true, creditName })

      // Confirmed GitHub without proof refused.
      expect((await call('/showcase/pages', { method: 'POST', who: whoFor(authorUid, 'github.com'), body: wrap() })).status).toBe(403)

      // Publish twice (at daily limit 2).
      const p1 = await call('/showcase/pages', { method: 'POST', who: whoFor(authorUid), body: wrap() })
      const p2 = await call('/showcase/pages', { method: 'POST', who: whoFor(authorUid), body: wrap('Emulator Alias') })
      expect(p1.status).toBe(201)
      expect(p2.status).toBe(201)
      const id1 = ((await p1.json()) as { id: string }).id
      const id2 = ((await p2.json()) as { id: string }).id
      createdIds.push(id1, id2)

      // Third publish hits daily limit.
      expect((await call('/showcase/pages', { method: 'POST', who: whoFor(authorUid), body: wrap() })).status).toBe(429)

      // Copy, opened, and author list work (opens summed from sharded counter subdocs via AggregateField.sum).
      expect((await call(`/showcase/pages/${id1}/copy`)).status).toBe(200)
      expect((await call(`/showcase/pages/${id1}/opened`, { method: 'POST' })).status).toBe(200)

      const listRes = await call('/me/showcase', { who: whoFor(authorUid) })
      expect(listRes.status).toBe(200)
      const listedPages = ((await listRes.json()) as { pages: { id: string; opens: number; authorName: string }[] }).pages
      expect(listedPages.map((p) => p.id).sort()).toEqual([id1, id2].sort())
      expect(listedPages.find((p) => p.id === id1)?.opens).toBe(1)
      expect(listedPages.find((p) => p.id === id1)?.authorName).toBe('Ada Emulator')
      expect(listedPages.find((p) => p.id === id2)?.authorName).toBe('Emulator Alias')

      // Anonymous report with Turnstile succeeds and stores no reporter identity.
      const repRes = await call(`/showcase/pages/${id1}/report`, {
        method: 'POST',
        who: whoFor(otherUid),
        headers: { [PROOF_HEADER]: 'emu-token' },
        body: { reason: 'spam', details: 'Emu test report' },
      })
      expect(repRes.status).toBe(201)
      const reportSnap = await db.collection(SHOWCASE_COLLECTIONS.reports).where('targetId', '==', id1).get()
      expect(reportSnap.docs).toHaveLength(1)
      reportIds.push(reportSnap.docs[0]!.id)
      const reportData = reportSnap.docs[0]!.data()
      expect(Object.keys(reportData).sort()).toEqual(['createdAt', 'details', 'reason', 'status', 'targetId', 'targetType'])

      // Withdraw scrubs title and authorName to "", deletes payload/current and card/current, and returns 404 everywhere.
      expect((await call(`/showcase/pages/${id1}`, { method: 'DELETE', who: whoFor(otherUid) })).status).toBe(403)
      expect((await call(`/showcase/pages/${id1}`, { method: 'DELETE', who: whoFor(authorUid) })).status).toBe(200)
      expect((await call(`/d/${id1}`)).status).toBe(404)
      expect((await call(`/d/${id1}/card.png`)).status).toBe(404)
      expect((await call(`/showcase/pages/${id1}/copy`)).status).toBe(404)
      expect((await db.collection(`${SHOWCASE_COLLECTIONS.pages}/${id1}/${SHOWCASE_SUBDOCS.payload}`).doc(SHOWCASE_SUBDOCS.current).get()).exists).toBe(false)
      expect((await db.collection(`${SHOWCASE_COLLECTIONS.pages}/${id1}/${SHOWCASE_SUBDOCS.card}`).doc(SHOWCASE_SUBDOCS.current).get()).exists).toBe(false)
      const withdrawnDoc = (await db.collection(SHOWCASE_COLLECTIONS.pages).doc(id1).get()).data()
      expect(withdrawnDoc).toMatchObject({ state: 'withdrawn', ownerUid: authorUid, title: '', authorName: '' })

      // Neutral refusal on report for withdrawn page.
      const withdrawnReport = await call(`/showcase/pages/${id1}/report`, {
        method: 'POST',
        headers: { [PROOF_HEADER]: 'emu-token' },
        body: { reason: 'spam' },
      })
      expect(withdrawnReport.status).toBe(404)
      expect(await withdrawnReport.json()).toEqual({ error: 'unavailable' })
    } finally {
      globalThis.fetch = origFetch
      for (const id of createdIds) await db.recursiveDelete(db.collection(SHOWCASE_COLLECTIONS.pages).doc(id))
      await db.collection(SHOWCASE_COLLECTIONS.accounts).doc(authorUid).delete()
      for (const id of reportIds) await db.collection(SHOWCASE_COLLECTIONS.reports).doc(id).delete()
      await db.terminate()
    }
  },
  30_000,
)

it.runIf(process.env.FIRESTORE_EMULATOR_HOST)(
  'allows withdraw, hide, and unrelated reads while 32 parallel /opened loops flood one page',
  async () => {
    const db = new Firestore({ projectId: 'sruja-share-test' })
    const store = createShowcaseStore(firestoreShareDb(db))
    const authorUid = `emu-flood-${crypto.randomUUID().slice(0, 8)}`
    const modUid = `emu-flood-mod-${crypto.randomUUID().slice(0, 8)}`
    const png = new Uint8Array(new ArrayBuffer(16))
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const createdIds: string[] = []

    const env: Env = {
      SHARES: { head: async () => null, get: async () => null, put: async () => {}, delete: async () => {} },
      ALLOWED_ORIGINS: 'https://app.sruja.ai',
      clientAddress: () => '198.51.100.13',
      SHOWCASE: {
        enabled: true,
        store,
        moderators: parseShowcaseModerators(modUid),
        readBound: createShowcaseReadBound(32),
        drawCard: async () => ({ png, drawn: 'bare', peakRssBytes: 0 }),
        bareCardPng: () => png,
        renderPage: renderShowcasePage,
        renderInlineSvg: renderShowcaseInlineSvg,
        renderErrorPage: renderShowcaseErrorPage,
      },
    }
    const whoFor = (uid: string): Who => ({
      uid,
      displayName: 'Flood Author',
      email: `${uid}@example.org`,
      emailVerified: true,
      personalGoogle: true,
      authTime: NOW / 1000,
      signInProvider: 'google.com',
    })
    const call = (path: string, method = 'GET', uid?: string, body?: unknown) =>
      answer(
        new Request(`https://share.internal${path}`, {
          method,
          headers: {
            ...(uid ? { Authorization: `Bearer ${uid}` } : {}),
            ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          },
          body: body !== undefined ? JSON.stringify(body) : undefined,
        }),
        { ...env, verifyFirebase: async () => (uid ? whoFor(uid) : null) },
        () => NOW,
      )

    try {
      const diagram = copyOf({ title: 'Flood Target' })
      for (let i = 0; i < 3; i += 1) {
        const res = await call('/showcase/pages', 'POST', authorUid, { diagram, creditConfirmed: true, creditName: 'Flood Author' })
        expect(res.status).toBe(201)
        createdIds.push(((await res.json()) as { id: string }).id)
      }
      const [withdrawTarget, hideTarget, unrelatedPage] = createdIds as [string, string, string]

      // Sustain 32 parallel /opened loops for 3 s without rate limiter to stress lock contention and readBound.
      const runFlood = async (targetId: string, action: () => Promise<Response>) => {
        let active = true
        const loops = Array.from({ length: 32 }, async () => {
          while (active) {
            await call(`/showcase/pages/${targetId}/opened`, 'POST')
          }
        })
        await new Promise((r) => setTimeout(r, 3000))
        const [actionRes, unrelatedRes] = await Promise.all([action(), call(`/d/${unrelatedPage}`)])
        active = false
        await Promise.allSettled(loops)
        expect(actionRes.status).toBe(200)
        expect(unrelatedRes.status).toBe(200)
        expect((await call(`/d/${targetId}`)).status).toBe(404)
      }

      await runFlood(withdrawTarget, () => call(`/showcase/pages/${withdrawTarget}`, 'DELETE', authorUid))
      await runFlood(hideTarget, () => call(`/showcase/pages/${hideTarget}/hide`, 'POST', modUid))
    } finally {
      for (const id of createdIds) await db.recursiveDelete(db.collection(SHOWCASE_COLLECTIONS.pages).doc(id))
      await db.collection(SHOWCASE_COLLECTIONS.accounts).doc(authorUid).delete()
      const logs = await db.collection(SHOWCASE_COLLECTIONS.moderationLog).where('targetId', 'in', createdIds).get()
      for (const doc of logs.docs) await doc.ref.delete()
      await db.terminate()
    }
  },
  30_000,
)
