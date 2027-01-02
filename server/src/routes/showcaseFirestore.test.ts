import { Firestore } from '@google-cloud/firestore'
import { expect, it } from 'vitest'
import { copyOf } from '../card/fixtures.ts'
import { firestoreShareDb } from '../firestoreShareDb.ts'
import type { Who } from '../http.ts'
import { answer, type Env } from '../service.ts'
import { renderShowcaseErrorPage, renderShowcasePage } from '../showcasePage.ts'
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
      const pageRes = await call(`/${visibleId}`)
      expect(pageRes.status).toBe(200)
      expect(pageRes.headers.get('Cache-Control')).toBe('no-store')
      expect(pageRes.headers.get('X-Robots-Tag')).toBe('noindex')
      expect(pageRes.headers.get('Content-Security-Policy')).toBe(SHOWCASE_CSP)
      expect(await pageRes.text()).toContain('Orders API')

      const cardRes = await call(`/${visibleId}/card.png`)
      expect(cardRes.status).toBe(200)
      expect(Buffer.from(await cardRes.arrayBuffer()).equals(PNG)).toBe(true)

      // Hidden and withdrawn return 404.
      expect((await call(`/${hiddenId}`)).status).toBe(404)
      expect((await call(`/${withdrawnId}`)).status).toBe(404)

      // Non-moderator is refused.
      expect((await call(`/showcase/pages/${visibleId}/hide`, 'POST', 'not-mod')).status).toBe(403)
      expect((await call('/me/moderation/reports', 'GET', 'not-mod')).status).toBe(403)

      // Moderator hide & restore.
      expect((await call(`/showcase/pages/${visibleId}/hide`, 'POST', MOD_UID)).status).toBe(200)
      expect((await call(`/${visibleId}`)).status).toBe(404)
      expect((await call(`/showcase/pages/${visibleId}/show`, 'POST', MOD_UID)).status).toBe(200)
      expect((await call(`/${visibleId}`)).status).toBe(200)

      // Withdrawn cannot be restored.
      expect((await call(`/showcase/pages/${withdrawnId}/show`, 'POST', MOD_UID)).status).toBe(409)

      // Suspend hides only visible pages; restore brings back only suspension-hidden pages and preserves unrelated account fields.
      expect((await call(`/showcase/accounts/${AUTHOR_UID}/suspend`, 'POST', MOD_UID)).status).toBe(200)
      expect((await db.collection(SHOWCASE_COLLECTIONS.accounts).doc(AUTHOR_UID).get()).data()).toMatchObject({
        suspended: true,
        publishedToday: 3,
        termsAcceptedAt: '2027-01-01T00:00:00.000Z',
      })
      expect((await call(`/${visibleId}`)).status).toBe(404)
      expect((await call(`/${visibleId}/card.png`)).status).toBe(404)
      expect((await call(`/showcase/accounts/${AUTHOR_UID}/restore`, 'POST', MOD_UID)).status).toBe(200)
      expect((await db.collection(SHOWCASE_COLLECTIONS.accounts).doc(AUTHOR_UID).get()).data()).toMatchObject({
        suspended: false,
        publishedToday: 3,
        termsAcceptedAt: '2027-01-01T00:00:00.000Z',
      })
      expect((await call(`/${visibleId}`)).status).toBe(200)
      expect((await call(`/${hiddenId}`)).status).toBe(404)
      expect((await call(`/${withdrawnId}`)).status).toBe(404)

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
