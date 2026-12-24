import { describe, expect, it } from 'vitest'
import { aFakeDb } from '../test/shareDb.ts'
import { shareRecords } from './shareRecords.ts'
import { fromWatcherData, toWatcherData } from './shareDocs.ts'
import type { Watcher } from './records.ts'

const epoch = new Date(0)
const made = new Date('2026-01-01T00:00:00Z')
const expires = new Date('2026-02-01T00:00:00Z')

// Seed raw documents so older records exercise the reader without passing through today's writer.
describe('reading stored share documents', () => {
  it('distinguishes a missing share from a legacy record with no expiry', async () => {
    const db = aFakeDb()
    const store = shareRecords(db)
    expect(await store.get('missing')).toBeNull()
    await db.collection('shares').doc('old').set({ createdAt: made.toISOString(), updatedAt: made.getTime() })
    expect(await store.get('old')).toStrictEqual({
      id: 'old', mode: 'link', ownerUid: '', title: '', createdAt: made, updatedAt: made, expiresAt: epoch,
    })
  })

  it('keeps the account of a watcher and not an address, and reads a doc that still has one', () => {
    const watcher: Watcher = { uid: 'user-2', since: made, lastSeenVersion: 3, expiresAt: expires }

    // Written today: the doc has the account, and no address.
    expect(Object.keys(toWatcherData(watcher)).sort()).toEqual(['expiresAt', 'lastSeenVersion', 'since', 'uid'])
    // Written before this: the address that was kept is not given back.
    const read = fromWatcherData({ ...toWatcherData(watcher), email: 'mate@example.com' })
    expect(read).toEqual(watcher)
    expect(read).not.toHaveProperty('email')
  })

  it.each(['broken', {}, { toDate: false }])('treats invalid expiry %j as expired', async expiresAt => {
    const db = aFakeDb()
    await db.collection('shares').doc('old').set({ expiresAt })
    expect((await shareRecords(db).get('old'))?.expiresAt).toEqual(epoch)
  })

  it('lists only the owner’s summaries in expiry order without sharing document bodies', async () => {
    const db = aFakeDb()
    const shares = db.collection('shares')
    const common = { ownerUid: 'a', title: 'Orders', createdAt: made, updatedAt: made }
    await shares.doc('later').set({ ...common, mode: 'team', days: 31, teamDomain: 'example.org',
      expiresAt: { toDate: () => expires }, diagramJson: '{}', note: 'private' })
    await shares.doc('other').set({ ...common, ownerUid: 'b' })
    await shares.doc('first').set({ ...common, expiresAt: made, wordDigest: 'omitted' })
    expect(await shareRecords(db).listFor('a')).toStrictEqual([
      { ...common, id: 'first', mode: 'link', expiresAt: made },
      { ...common, id: 'later', mode: 'team', days: 31, teamDomain: 'example.org', expiresAt: expires },
    ])
  })

  it.each(['old', {}, { diagram: '' }, { diagram: 'd', block: '' }, { diagram: 'd', block: 7 }])(
    'drops malformed landing %j from both the head and the historical version', async landing => {
      const db = aFakeDb()
      const store = shareRecords(db)
      const record = { landing, diagramJson: '{}', expiresAt: expires }
      await db.collection('shares').doc('link').set({ ...record, mode: 'team' })
      await db.collection('shares/link/versions').doc('1').set({ ...record, n: 1 })
      const head = await store.get('link')
      expect(head).toMatchObject({ mode: 'team', diagramJson: '{}' })
      expect(head).not.toHaveProperty('landing')
      expect(await store.versions('link', { createdAt: epoch })).toStrictEqual([
        { n: 1, diagramJson: '{}', publishedAt: epoch, publishedBy: '', note: '', summary: '', expiresAt: expires },
      ])
    },
  )

  it('keeps diagram-only landings when reading history with sparse older versions', async () => {
    const db = aFakeDb()
    const versions = db.collection('shares/link/versions')
    await versions.doc('2').set({ n: 2, landing: { diagram: 'orders' }, publishedAt: made, expiresAt: expires })
    await versions.doc('1').set({ n: 1 })
    expect(await shareRecords(db).versions('link', { createdAt: epoch })).toStrictEqual([
      { n: 1, diagramJson: '', publishedAt: epoch, publishedBy: '', note: '', summary: '', expiresAt: epoch },
      { n: 2, diagramJson: '', publishedAt: made, publishedBy: '', note: '', summary: '', expiresAt: expires, landing: { diagram: 'orders' } },
    ])
  })
})
