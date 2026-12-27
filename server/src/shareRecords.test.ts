import { describe, expect, it } from 'vitest'
import { Firestore, Timestamp } from '@google-cloud/firestore'
import { firestoreShareDb } from './firestoreShareDb.ts'
import { shareRecords } from './shareRecords.ts'
import { aFakeDb } from '../test/shareDb.ts'
import type { Hook, ShareRecord, TeamPublish, TeamVersion } from './shareRecords.ts'

/*
 * `shares/{id}` is tried out against the Firestore emulator the way it is run in production. Without an emulator these
 * say so and do nothing. The TTL field is held to a Timestamp: a string here would leave the document forever.
 */

const on = process.env.FIRESTORE_EMULATOR_HOST !== undefined
const noted = on ? 'against the emulator' : 'skipped: FIRESTORE_EMULATOR_HOST is not set'

const MADE = new Date(Date.UTC(2026, 11, 12, 9, 30))
/** The expiry a watcher or a channel is given: the life its link had at the moment it was made. */
const LINK_EXPIRES = new Date(MADE.getTime() + 90 * 24 * 60 * 60 * 1000)

function aShare(over: Partial<Omit<ShareRecord, 'id'>> = {}): Omit<ShareRecord, 'id'> {
  return {
    ownerUid: 'user-1',
    mode: 'link',
    title: 'Checkout',
    wordDigest: 'a'.repeat(64),
    blobName: 's/abcdefghijklmnop',
    createdAt: MADE,
    updatedAt: MADE,
    expiresAt: new Date(MADE.getTime() + 365 * 24 * 60 * 60 * 1000),
    ...over,
  }
}

/** A team link, as a caller has read it. */
const LINK = aShare({ mode: 'team', teamDomain: 'example.com', expiresAt: LINK_EXPIRES })

describe(`share records ${noted}`, () => {
  it.runIf(on)('keeps what is put and gives the same record back', async () => {
    const db = new Firestore({ projectId: 'sruja-share-test' })
    const store = shareRecords(firestoreShareDb(db), () => MADE)
    const id = `link-${Date.now()}`
    const record = aShare()

    await store.put(id, record)
    const back = await store.get(id)

    expect(back?.id).toBe(id)
    expect(back?.ownerUid).toBe('user-1')
    expect(back?.mode).toBe('link')
    expect(back?.title).toBe('Checkout')
    expect(back?.wordDigest).toBe('a'.repeat(64))
    expect(back?.expiresAt.toISOString()).toBe(record.expiresAt.toISOString())
    await db.terminate()
  })

  it.runIf(on)('keeps the expiry as a Timestamp, so the TTL policy can take it away', async () => {
    const db = new Firestore({ projectId: 'sruja-share-test' })
    const store = shareRecords(firestoreShareDb(db), () => MADE)
    const id = `ttl-${Date.now()}`

    await store.put(id, aShare({ mode: 'team', teamDomain: 'example.com', diagramJson: '{"blocks":[]}' }))
    const kept = await db.collection('shares').doc(id).get()
    const data = kept.data() ?? {}
    const expireAt = data.expiresAt as Timestamp | string | Date | undefined

    expect(expireAt).toBeTruthy()
    expect(typeof expireAt).not.toBe('string')
    const at = expireAt instanceof Date ? expireAt : (expireAt as Timestamp).toDate()
    expect(at.toISOString()).toBe(aShare().expiresAt.toISOString())
    await db.terminate()
  })

  it.runIf(on)('holds a team diagram as one JSON string the server can read', async () => {
    const db = new Firestore({ projectId: 'sruja-share-test' })
    const store = shareRecords(firestoreShareDb(db), () => MADE)
    const id = `team-${Date.now()}`
    const diagram = { name: 'Checkout', blocks: [{ id: 'b1' }] }
    const diagramJson = JSON.stringify(diagram)

    await store.put(id, aShare({ mode: 'team', teamDomain: 'example.com', days: 90, diagramJson }))
    const back = await store.get(id)

    expect(back?.mode).toBe('team')
    expect(back?.teamDomain).toBe('example.com')
    expect(back?.diagramJson).toBe(diagramJson)
    expect(JSON.parse(back!.diagramJson!)).toEqual(diagram)
    await db.terminate()
  })

  it.runIf(on)('lists what one owner made, and nothing of another', async () => {
    const db = new Firestore({ projectId: 'sruja-share-test' })
    const store = shareRecords(firestoreShareDb(db), () => MADE)
    const stamp = Date.now()
    const owner = `owner-${stamp}`
    await store.put(`mine-a-${stamp}`, aShare({ ownerUid: owner, expiresAt: new Date(MADE.getTime() + 1000) }))
    await store.put(`mine-b-${stamp}`, aShare({ ownerUid: owner, expiresAt: new Date(MADE.getTime() + 2000) }))
    await store.put(`theirs-${stamp}`, aShare({ ownerUid: `other-${stamp}` }))

    const mine = await store.listFor(owner)
    expect(mine).toHaveLength(2)
    expect(mine[0]!.id.startsWith('mine-')).toBe(true)
    expect(mine[0]!.title).toBe('Checkout')
    expect(mine[0]!.expiresAt.getTime()).toBeLessThan(mine[1]!.expiresAt.getTime())
    await db.terminate()
  })

  it.runIf(on)('takes one away and says nothing when it was already gone', async () => {
    const db = new Firestore({ projectId: 'sruja-share-test' })
    const store = shareRecords(firestoreShareDb(db), () => MADE)
    const id = `gone-${Date.now()}`
    await store.put(id, aShare())

    await store.delete(id)
    expect(await store.get(id)).toBeNull()
    await store.delete(id)
    await db.terminate()
  })

  it.runIf(on)('two publishes standing on the same version let one through and tell the other stale', async () => {
    const db = new Firestore({ projectId: 'sruja-share-test' })
    const store = shareRecords(firestoreShareDb(db), () => MADE)
    const id = `race-${Date.now()}`
    try {
      expect(await store.publishVersion(id, aPublish(1), null, 20)).toBe('ok')
      const candidates = [aPublish(2), aPublish(2, { diagramJson: JSON.stringify({ name: 'racing', blocks: [] }) })]
      const results = await Promise.all(candidates.map(candidate => store.publishVersion(id, candidate, 1, 20)))
      expect([...results].sort()).toEqual(['ok', 'stale'])
      const diagramJson = candidates[results.indexOf('ok')]!.diagramJson
      expect(await store.get(id)).toMatchObject({ version: 2, diagramJson })
      expect(await store.versions(id, LINK)).toMatchObject([{ n: 1 }, { n: 2, diagramJson }])
    } finally {
      await db.terminate()
    }
  }, 30_000)

  it.runIf(on)('a publish moves the versions, watchers and channels of its link to the new expiry, as Timestamps the TTL counts', async () => {
    const db = new Firestore({ projectId: 'sruja-share-test' })
    const DAY = 24 * 60 * 60 * 1000
    let now = new Date(MADE.getTime() + 60 * DAY)
    const store = shareRecords(firestoreShareDb(db), () => now)
    const id = `renew-${Date.now()}`
    await store.publishVersion(id, aPublish(1, { expiresAt: LINK_EXPIRES }), null, 20)
    const watcher = { uid: 'user-2', since: MADE, lastSeenVersion: 1, expiresAt: LINK_EXPIRES }
    await store.watch(id, LINK, watcher)
    const under = db.collection('shares').doc(id)
    const watchDoc = under.collection('watchers').doc(watcher.uid)
    await watchDoc.update({ email: 'legacy@example.com' })
    await store.putHook(id, LINK, aHook(1))
    now = new Date(now.getTime() + DAY)
    const renewed = new Date(now.getTime() + 90 * DAY)

    // Reads come before the first write, and the updates after it, as Firestore requires of a transaction.
    expect(await store.publishVersion(id, aPublish(2, { expiresAt: renewed, publishedAt: now, updatedAt: now }), 1, 20)).toBe('ok')
    expect((await watchDoc.get()).data()).toEqual({
      ...watcher, since: Timestamp.fromDate(MADE), linkMadeAt: Timestamp.fromDate(MADE), expiresAt: Timestamp.fromDate(renewed),
    })
    expect(await store.watch(id, LINK, { ...watcher, since: now })).toBe(true)
    expect(await store.putHook(id, LINK, aHook(2))).toBe('ok')

    const stored = await db.getAll(
      under.collection('versions').doc('1'),
      watchDoc,
      under.collection('hooks').doc('1'),
      under.collection('hooks').doc('2'),
    )
    expect(stored.every((one) => one.exists)).toBe(true)
    for (const one of stored) {
      const expiry = one.data()!.expiresAt as Timestamp
      expect(expiry).toBeInstanceOf(Timestamp)
      expect(expiry.toDate().getTime()).toBe(renewed.getTime())
    }
    await db.terminate()
  }, 30_000)
})

function aVersion(n: number): TeamVersion {
  return {
    n,
    diagramJson: JSON.stringify({ name: `version ${n}`, blocks: [] }),
    note: `note ${n}`,
    summary: `summary ${n}`,
    publishedAt: new Date(MADE.getTime() + n * 1000),
    publishedBy: 'maker@example.com',
    expiresAt: new Date(MADE.getTime() + 365 * 24 * 60 * 60 * 1000),
  }
}

function aHook(n: number): Hook {
  return {
    n,
    url: `https://hooks.slack.com/services/ABCD/part-${n}`,
    failures: 0,
    disabled: false,
    createdAt: new Date(MADE.getTime() + n * 1000),
    expiresAt: LINK_EXPIRES,
  }
}

/** The link record of one publish, as `publishVersion` is handed it: the version's number names the drawing. */
function aPublish(version: number, over: Partial<Omit<ShareRecord, 'id'>> = {}): TeamPublish {
  return {
    ownerUid: 'user-1',
    mode: 'team',
    teamDomain: 'example.com',
    title: 'Checkout',
    days: 90,
    diagramJson: JSON.stringify({ name: `drawing ${version}`, blocks: [] }),
    version,
    note: '',
    summary: '',
    publishedAt: new Date(MADE.getTime() + version * 1000),
    createdAt: MADE,
    updatedAt: MADE,
    expiresAt: new Date(MADE.getTime() + 365 * 24 * 60 * 60 * 1000),
    publishedBy: 'maker@example.com',
    publisherUid: 'user-1',
    ...over,
  }
}

describe('share records against a fake db', () => {
  it('writes the baseline of an old link with its first numbered version, and lists them oldest first', async () => {
    const store = shareRecords(aFakeDb(), () => MADE)
    const id = 'team-1'
    const first = aVersion(1)
    const second = aVersion(2)

    await store.put(id, aShare({ mode: 'team', teamDomain: 'example.com' }))
    const { n: _n, ...body } = second
    expect(await store.publishVersion(id, { ...aPublish(2), ...body }, 1, 20, first)).toBe('ok')
    const kept = await store.versions(id, LINK)

    expect(kept).toEqual([first, second])
    expect(kept[1]!.publishedAt).toBeInstanceOf(Date)
  })

  it('a publish past keep takes the one oldest version out', async () => {
    const store = shareRecords(aFakeDb(), () => MADE)
    const id = 'team-1'
    await store.publishVersion(id, aPublish(1), null, 20)
    for (let n = 2; n <= 20; n++) await store.publishVersion(id, aPublish(n), n - 1, 20)

    // The 21st publish stands on version 20, so exactly one id — version 1 — can still be below the keep line.
    await store.publishVersion(id, aPublish(21), 20, 20)
    const kept = await store.versions(id, LINK)

    expect(kept).toHaveLength(20)
    // n 2…21: version 1 is gone.
    expect(kept.map((one) => one.n)).toEqual(Array.from({ length: 20 }, (_, at) => at + 2))
  })

  it('an earlier publish prunes nothing past its one old version', async () => {
    const store = shareRecords(aFakeDb(), () => MADE)
    const id = 'team-1'
    await store.publishVersion(id, aPublish(1), null, 20)
    for (let n = 2; n <= 21; n++) await store.publishVersion(id, aPublish(n), n - 1, 20)
    expect((await store.versions(id, LINK)).map((one) => one.n)).toEqual(Array.from({ length: 20 }, (_, at) => at + 2))

    await store.publishVersion(id, aPublish(22), 21, 20)

    expect((await store.versions(id, LINK)).map((one) => one.n)).toEqual(Array.from({ length: 20 }, (_, at) => at + 3))
  })

  it('a publish writes the link and its version at once, and says ok', async () => {
    const store = shareRecords(aFakeDb(), () => MADE)
    const id = 'team-1'
    // The link stands at version 1, its history begun the usual way.
    await store.publishVersion(id, aPublish(1), null, 20)

    const said = await store.publishVersion(id, aPublish(2), 1, 20)

    expect(said).toBe('ok')
    expect((await store.get(id))?.version).toBe(2)
    const kept = await store.versions(id, LINK)
    expect(kept.map((one) => one.n)).toEqual([1, 2])
    expect(kept[1]!.publishedBy).toBe('maker@example.com')
    expect(kept[1]!.publishedAt).toBeInstanceOf(Date)
  })

  it('a publish standing on an older version is told stale, and nothing is written', async () => {
    const store = shareRecords(aFakeDb(), () => MADE)
    const id = 'team-1'
    await store.publishVersion(id, aPublish(1), null, 20)
    await store.publishVersion(id, aPublish(2), 1, 20)

    // Two publishes that read version 1 both stand on it; the second to run finds version 2 live instead.
    const said = await store.publishVersion(id, aPublish(2, { diagramJson: JSON.stringify({ name: 'racing', blocks: [] }) }), 1, 20)

    expect(said).toBe('stale')
    expect((await store.get(id))?.diagramJson).toBe(aPublish(2).diagramJson)
    expect((await store.versions(id, LINK)).map((one) => one.n)).toEqual([1, 2])
  })

  it('a publish reads the link through the transaction, on the doc it writes', async () => {
    const gotInTx: string[] = []
    const store = shareRecords(aFakeDb(gotInTx), () => MADE)
    const id = 'team-1'

    await store.publishVersion(id, aPublish(1), null, 20)

    // The read that decides ok or stale went through tx.get on the link doc itself: only a read the transaction
    // made is checked against what else wrote while this one ran.
    expect(gotInTx).toEqual([`shares/${id}`, `cancelledPublishes/${id}:dXNlci0x`, `cancelledPublishes/${id}`])
  })

  it('the last-seen bookkeeping reads its doc through the transaction too', async () => {
    const gotInTx: string[] = []
    const store = shareRecords(aFakeDb(gotInTx), () => MADE)
    const id = 'team-1'
    await store.put(id, LINK)
    await store.watch(id, LINK, { uid: 'user-2', since: MADE, lastSeenVersion: 1, expiresAt: LINK_EXPIRES })

    await store.setLastSeen(id, 'user-2', 4, LINK)

    expect(gotInTx.at(-1)).toBe(`shares/${id}/watchers/user-2`)
  })

  it('a tx.get in one transaction sees what an earlier tx.set in it wrote', async () => {
    const db = aFakeDb()
    const doc = db.collection('shares').doc('team-1')

    const seen = await db.runTransaction(async (tx) => {
      await tx.set(doc, { version: 5 })
      const now = await tx.get(doc)
      const data = now.data?.() ?? {}
      return { exists: now.exists, version: data.version }
    })

    expect(seen).toEqual({ exists: true, version: 5 })
  })

  it('a first make is told stale where a link is already there', async () => {
    const store = shareRecords(aFakeDb(), () => MADE)
    const id = 'team-1'
    await store.put(id, aPublish(1))

    const said = await store.publishVersion(id, aPublish(1), null, 20)

    expect(said).toBe('stale')
    expect(await store.versions(id, LINK)).toEqual([])
  })

  it('deleting a team link takes its versions', async () => {
    const store = shareRecords(aFakeDb(), () => MADE)
    const id = 'team-1'
    await store.put(id, LINK)
    await store.publishVersion(id, aPublish(2), 1, 20, aVersion(1))
    expect(await store.versions(id, LINK)).toHaveLength(2)

    await store.deleteTeam(id, LINK)

    expect(await store.versions(id, LINK)).toEqual([])
    expect(await store.get(id)).toBeNull()
  })

  it('deleting a team link takes its watchers', async () => {
    const store = shareRecords(aFakeDb(), () => MADE)
    const id = 'team-1'
    await store.put(id, LINK)
    await store.watch(id, LINK, { uid: 'user-2', since: MADE, lastSeenVersion: 1, expiresAt: LINK_EXPIRES })
    await store.watch(id, LINK, { uid: 'user-3', since: MADE, lastSeenVersion: 1, expiresAt: LINK_EXPIRES })

    await store.deleteTeam(id, LINK)

    expect(await store.watchers(id)).toEqual([])
    expect((await store.watchingFor('user-2')).some((one) => one.id === id)).toBe(false)
  })

  it('toData keeps version, note, summary and publishedAt on the link record', async () => {
    const store = shareRecords(aFakeDb(), () => MADE)
    const id = 'team-1'
    const publishedAt = new Date(MADE.getTime() + 60 * 1000)

    await store.put(
      id,
      aShare({ mode: 'team', teamDomain: 'example.com', version: 7, note: 'first look', summary: 'Checkout: one look', publishedAt }),
    )
    const back = await store.get(id)

    expect(back?.version).toBe(7)
    expect(back?.note).toBe('first look')
    expect(back?.summary).toBe('Checkout: one look')
    expect(back?.publishedAt).toEqual(publishedAt)
  })

  it('watching again keeps the first since and the newest last seen', async () => {
    const store = shareRecords(aFakeDb(), () => MADE)
    const id = 'team-1'
    await store.put(id, LINK)
    await store.watch(id, LINK, { uid: 'user-2', since: MADE, lastSeenVersion: 1, expiresAt: LINK_EXPIRES })

    await store.watch(id, LINK, { uid: 'user-2', since: new Date(MADE.getTime() + 5000), lastSeenVersion: 3, expiresAt: LINK_EXPIRES })
    const kept = await store.watchers(id)

    expect(kept).toEqual([{ uid: 'user-2', since: MADE, lastSeenVersion: 3, expiresAt: LINK_EXPIRES }])
  })

  it('unwatch takes the watcher away, and says nothing when they were already gone', async () => {
    const store = shareRecords(aFakeDb(), () => MADE)
    const id = 'team-1'
    await store.put(id, LINK)
    await store.watch(id, LINK, { uid: 'user-2', since: MADE, lastSeenVersion: 1, expiresAt: LINK_EXPIRES })

    await store.unwatch(id, 'user-2', LINK)
    expect(await store.watchers(id)).toEqual([])

    await store.unwatch(id, 'user-2', LINK)
    expect(await store.watchers(id)).toEqual([])
  })

  it('last seen moves the watcher, and says nothing for a stranger', async () => {
    const store = shareRecords(aFakeDb(), () => MADE)
    const id = 'team-1'
    await store.put(id, LINK)
    await store.watch(id, LINK, { uid: 'user-2', since: MADE, lastSeenVersion: 1, expiresAt: LINK_EXPIRES })

    // Someone who does not watch the link leaves nothing behind and changes nothing.
    await store.setLastSeen(id, 'user-9', 9, LINK)
    expect(await store.watchers(id)).toEqual([{ uid: 'user-2', since: MADE, lastSeenVersion: 1, expiresAt: LINK_EXPIRES }])

    // Moving the last seen leaves the watcher's expiry alone.
    await store.setLastSeen(id, 'user-2', 4, LINK)
    expect(await store.watchers(id)).toEqual([{ uid: 'user-2', since: MADE, lastSeenVersion: 4, expiresAt: LINK_EXPIRES }])
  })

  it('updates a legacy watcher without retaining its old address', async () => {
    const db = aFakeDb()
    const store = shareRecords(db, () => MADE)
    const id = 'team-1'
    await store.put(id, LINK)
    const doc = db.collection(`shares/${id}/watchers`).doc('user-2')
    const existing = { uid: 'user-2', linkMadeAt: MADE, since: MADE, lastSeenVersion: 1, expiresAt: LINK_EXPIRES }
    await doc.set({ ...existing, email: 'mate@example.com' })

    expect(await store.setLastSeen(id, 'user-2', 4, LINK)).toBe(true)

    expect((await doc.get()).data?.()).toEqual({ ...existing, lastSeenVersion: 4 })
  })

  it('watchingFor finds the watches of one person, each with its share\u2019s id', async () => {
    const store = shareRecords(aFakeDb(), () => MADE)
    await store.put('team-1', LINK)
    await store.put('team-2', LINK)
    await store.watch('team-1', LINK, { uid: 'user-2', since: MADE, lastSeenVersion: 1, expiresAt: LINK_EXPIRES })
    await store.watch('team-2', LINK, { uid: 'user-2', since: MADE, lastSeenVersion: 2, expiresAt: LINK_EXPIRES })
    await store.watch('team-1', LINK, { uid: 'user-9', since: MADE, lastSeenVersion: 5, expiresAt: LINK_EXPIRES })

    const mine = await store.watchingFor('user-2')

    expect(mine.map((one) => one.id).sort()).toEqual(['team-1', 'team-2'])
    expect(mine.every((one) => one.watcher.uid === 'user-2')).toBe(true)
  })

  it('a watcher round-trip carries the expiry its link had at the moment they watched', async () => {
    const store = shareRecords(aFakeDb(), () => MADE)
    const id = 'team-1'
    await store.put(id, LINK)

    await store.watch(id, LINK, { uid: 'user-2', since: MADE, lastSeenVersion: 1, expiresAt: LINK_EXPIRES })
    const kept = await store.watchers(id)

    expect(kept[0]?.expiresAt).toEqual(LINK_EXPIRES)
    expect(kept[0]?.expiresAt).toBeInstanceOf(Date)
  })

  it('a hook round-trip carries the expiry its link had at the moment it was added', async () => {
    const store = shareRecords(aFakeDb(), () => MADE)
    const id = 'team-1'
    await store.put(id, LINK)

    await store.putHook(id, LINK, aHook(1))
    const kept = await store.hooks(id, LINK)

    expect(kept[0]?.expiresAt).toEqual(LINK_EXPIRES)
    expect(kept[0]?.expiresAt).toBeInstanceOf(Date)
  })

  it.each([false, true])('uses the new expiry for a watch read before republishing (already watching: %s)', async (alreadyWatching) => {
    const now = new Date(MADE.getTime() + 60 * 24 * 60 * 60 * 1000)
    const store = shareRecords(aFakeDb(), () => now)
    const id = 'team-1'
    const watcher = { uid: 'user-2', since: MADE, lastSeenVersion: 1, expiresAt: LINK_EXPIRES }
    expect(await store.publishVersion(id, aPublish(1, { expiresAt: LINK_EXPIRES }), null, 20)).toBe('ok')
    const before = (await store.get(id))!
    if (alreadyWatching) expect(await store.watch(id, before, watcher)).toBe(true)

    const renewed = new Date(LINK_EXPIRES.getTime() + 24 * 60 * 60 * 1000)
    expect(await store.publishVersion(id, aPublish(2, { expiresAt: renewed, publishedAt: now, updatedAt: now }), 1, 20)).toBe('ok')
    expect(await store.watch(id, before, { ...watcher, since: now, lastSeenVersion: 2 })).toBe(true)

    expect(await store.watchers(id)).toEqual([{
      ...watcher, since: alreadyWatching ? MADE : now, lastSeenVersion: 2, expiresAt: renewed,
    }])
  })

  it('uses the new expiry for a channel read before republishing', async () => {
    const now = new Date(MADE.getTime() + 60 * 24 * 60 * 60 * 1000)
    const store = shareRecords(aFakeDb(), () => now)
    const id = 'team-1'
    expect(await store.publishVersion(id, aPublish(1, { expiresAt: LINK_EXPIRES }), null, 20)).toBe('ok')
    const before = (await store.get(id))!
    const hook = aHook(1)

    const renewed = new Date(LINK_EXPIRES.getTime() + 24 * 60 * 60 * 1000)
    expect(await store.publishVersion(id, aPublish(2, { expiresAt: renewed, publishedAt: now, updatedAt: now }), 1, 20)).toBe('ok')
    expect(await store.putHook(id, before, hook)).toBe('ok')

    expect(await store.hooks(id, before)).toEqual([{ ...hook, expiresAt: renewed }])
  })

  it('renews a first watch and channel committed after the publish listed them', async () => {
    const now = new Date(MADE.getTime() + 60 * 24 * 60 * 60 * 1000)
    const db = aFakeDb()
    const store = shareRecords(db, () => now)
    const id = 'team-1'
    expect(await store.publishVersion(id, aPublish(1, { expiresAt: LINK_EXPIRES }), null, 20)).toBe('ok')
    const before = (await store.get(id))!
    let insert = true
    const publisher = shareRecords({
      ...db,
      runTransaction: (publish) => db.runTransaction(async (tx) => {
        const result = await publish(tx)
        if (insert) {
          insert = false
          const watcher = { uid: 'user-2', since: now, lastSeenVersion: 1, expiresAt: LINK_EXPIRES }
          expect(await store.watch(id, before, watcher)).toBe(true)
          expect(await store.putHook(id, before, aHook(1))).toBe('ok')
          expect((await store.watchers(id))[0]?.expiresAt).toEqual(LINK_EXPIRES)
          expect((await store.hooks(id, before))[0]?.expiresAt).toEqual(LINK_EXPIRES)
        }
        return result
      }),
    }, () => now)

    const renewed = new Date(LINK_EXPIRES.getTime() + 24 * 60 * 60 * 1000)
    expect(await publisher.publishVersion(id, aPublish(2, { expiresAt: renewed, publishedAt: now, updatedAt: now }), 1, 20)).toBe('ok')
    expect([(await store.watchers(id))[0]?.expiresAt, (await store.hooks(id, before))[0]?.expiresAt]).toEqual([renewed, renewed])
  })

  it('a publish moves each kept version, watcher and channel of its link to the link\'s new expiry', async () => {
    const DAY = 24 * 60 * 60 * 1000
    let now = new Date(MADE.getTime() + 60 * DAY)
    const store = shareRecords(aFakeDb(), () => now)
    const id = 'team-1'
    // Two months in: the link was made to live 90 days, and a teammate watches it and a channel is told of it.
    await store.publishVersion(id, aPublish(1, { expiresAt: LINK_EXPIRES }), null, 20)
    await store.watch(id, LINK, { uid: 'user-2', since: MADE, lastSeenVersion: 1, expiresAt: LINK_EXPIRES })
    await store.putHook(id, LINK, aHook(1))
    // The owner publishes again, and the link's life starts over from today.
    const renewed = new Date(now.getTime() + 90 * DAY)

    expect(await store.publishVersion(id, aPublish(2, { expiresAt: renewed, publishedAt: now, updatedAt: now }), 1, 20)).toBe('ok')

    expect((await store.get(id))?.expiresAt).toEqual(renewed)
    expect((await store.versions(id, LINK)).map((one) => one.expiresAt)).toEqual([renewed, renewed])
    expect((await store.watchers(id))[0]?.expiresAt).toEqual(renewed)
    expect((await store.hooks(id, LINK))[0]?.expiresAt).toEqual(renewed)
  })

  it('a publish that cuts the link\'s life moves them earlier too', async () => {
    const DAY = 24 * 60 * 60 * 1000
    let now = new Date(MADE.getTime() + DAY)
    const store = shareRecords(aFakeDb(), () => now)
    const id = 'team-1'
    await store.publishVersion(id, aPublish(1), null, 20)
    await store.watch(id, LINK, { uid: 'user-2', since: MADE, lastSeenVersion: 1, expiresAt: aPublish(1).expiresAt })
    await store.putHook(id, LINK, { ...aHook(1), expiresAt: aPublish(1).expiresAt })
    const cut = new Date(now.getTime() + 30 * DAY)

    expect(await store.publishVersion(id, aPublish(2, { expiresAt: cut, publishedAt: now, updatedAt: now }), 1, 20)).toBe('ok')

    expect((await store.versions(id, LINK)).map((one) => one.expiresAt)).toEqual([cut, cut])
    expect((await store.watchers(id))[0]?.expiresAt).toEqual(cut)
    expect((await store.hooks(id, LINK))[0]?.expiresAt).toEqual(cut)
  })

  it('cleans a legacy watcher address when renewing its expiry', async () => {
    const day = 24 * 60 * 60 * 1000
    const now = new Date(MADE.getTime() + day)
    const db = aFakeDb()
    const store = shareRecords(db, () => now)
    const id = 'team-1'
    expect(await store.publishVersion(id, aPublish(1, { expiresAt: LINK_EXPIRES }), null, 20)).toBe('ok')
    const watchers = db.collection(`shares/${id}/watchers`)
    const current = watchers.doc('user-2')
    const older = watchers.doc('user-3')
    const state = { uid: 'user-2', since: MADE, lastSeenVersion: 1, expiresAt: LINK_EXPIRES, extra: 'preserved' }
    const legacy = { ...state, email: 'legacy@example.com' }
    const earlier = { ...legacy, uid: 'user-3', since: new Date(MADE.getTime() - day) }
    await current.set(legacy)
    await older.set(earlier)
    const next = aPublish(2, { expiresAt: new Date(LINK_EXPIRES.getTime() + day), publishedAt: now, updatedAt: now })

    expect(await store.publishVersion(id, next, 0, 20)).toBe('stale')
    expect((await current.get()).data?.()).toEqual(legacy)
    expect(await store.publishVersion(id, next, 1, 20)).toBe('ok')

    expect((await current.get()).data?.()).toEqual({ ...state, expiresAt: next.expiresAt })
    expect((await older.get()).data?.()).toEqual(earlier)
  })

  it('a publish that is refused, stale or gone moves nothing', async () => {
    let now = new Date(MADE.getTime() + 24 * 60 * 60 * 1000)
    const store = shareRecords(aFakeDb(), () => now)
    const id = 'team-1'
    await store.publishVersion(id, aPublish(1), null, 20)
    await store.watch(id, LINK, { uid: 'user-2', since: MADE, lastSeenVersion: 1, expiresAt: aPublish(1).expiresAt })
    await store.putHook(id, LINK, { ...aHook(1), expiresAt: aPublish(1).expiresAt })
    const renewed = new Date(now.getTime() + 180 * 24 * 60 * 60 * 1000)
    const next = aPublish(2, { expiresAt: renewed, publishedAt: now, updatedAt: now })

    // Someone who is neither the owner nor a publisher of the link.
    expect(await store.publishVersion(id, { ...next, publisherUid: 'user-9', publishedBy: 'stranger@example.com' }, 1, 20)).toBe('refused')
    // A publish standing on a version that is not the live one.
    expect(await store.publishVersion(id, next, 7, 20)).toBe('stale')
    // A link that stopped after its publisher read it.
    await store.delete(id)
    expect(await store.publishVersion(id, next, 1, 20)).toBe('gone')

    const before = aPublish(1).expiresAt
    expect((await store.versions(id, LINK)).map((one) => one.expiresAt)).toEqual([before])
    expect((await store.watchers(id))[0]?.expiresAt).toEqual(before)
    expect((await store.hooks(id, LINK))[0]?.expiresAt).toEqual(before)
  })

  it('a first make renews nothing, and what an earlier link left under the same id keeps its own time', async () => {
    const DAY = 24 * 60 * 60 * 1000
    let now = new Date(MADE.getTime() + 2 * DAY)
    const store = shareRecords(aFakeDb(), () => now)
    const id = 'team-1'
    // The link that was there first: stopped, with a watcher left behind until their own time is up.
    await store.put(id, LINK)
    await store.watch(id, LINK, { uid: 'user-3', since: MADE, lastSeenVersion: 1, expiresAt: LINK_EXPIRES })
    await store.delete(id)
    // Another link is made under the same id, in another Workspace.
    const made = now
    const later = { mode: 'team' as const, ownerUid: 'user-7', teamDomain: 'other.example', createdAt: made }

    expect(await store.publishVersion(id, { ...aPublish(1), ownerUid: 'user-7', publisherUid: 'user-7', teamDomain: 'other.example', createdAt: made, publishedAt: made, updatedAt: made }, null, 20)).toBe('ok')
    expect((await store.watchers(id)).find((one) => one.uid === 'user-3')?.expiresAt).toEqual(LINK_EXPIRES)

    // The new link has a watcher and a channel of its own, and is published again.
    const first = (await store.get(id))!.expiresAt
    await store.watch(id, later, { uid: 'user-8', since: made, lastSeenVersion: 1, expiresAt: first })
    await store.putHook(id, later, { ...aHook(1), createdAt: made, expiresAt: first })
    now = new Date(made.getTime() + DAY)
    const renewed = new Date(now.getTime() + 90 * DAY)
    expect(await store.publishVersion(id, { ...aPublish(2, { expiresAt: renewed }), ownerUid: 'user-7', publisherUid: 'user-7', teamDomain: 'other.example', createdAt: made, publishedAt: now, updatedAt: now }, 1, 20)).toBe('ok')

    const watchers = await store.watchers(id)
    expect(watchers.find((one) => one.uid === 'user-8')?.expiresAt).toEqual(renewed)
    expect(watchers.find((one) => one.uid === 'user-3')?.expiresAt).toEqual(LINK_EXPIRES)
    expect((await store.hooks(id, later))[0]?.expiresAt).toEqual(renewed)
  })

  it('a link made before versions were kept moves its watcher and channel with its first numbered version', async () => {
    const DAY = 24 * 60 * 60 * 1000
    let now = new Date(MADE.getTime() + DAY)
    const store = shareRecords(aFakeDb(), () => now)
    const id = 'team-1'
    await store.put(id, aShare({ mode: 'team', teamDomain: 'example.com', diagramJson: '{"name":"first"}' }))
    await store.watch(id, LINK, { uid: 'user-2', since: MADE, lastSeenVersion: 1, expiresAt: LINK_EXPIRES })
    await store.putHook(id, LINK, aHook(1))
    const renewed = new Date(now.getTime() + 90 * DAY)

    // The old drawing is written as version 1 in the same transaction as version 2, with the link's new expiry.
    expect(await store.publishVersion(id, aPublish(2, { expiresAt: renewed, publishedAt: now, updatedAt: now }), 1, 20, { ...aVersion(1), expiresAt: renewed })).toBe('ok')

    expect((await store.versions(id, LINK)).map((one) => one.expiresAt)).toEqual([renewed, renewed])
    expect((await store.watchers(id))[0]?.expiresAt).toEqual(renewed)
    expect((await store.hooks(id, LINK))[0]?.expiresAt).toEqual(renewed)
  })

  it('a link past its keep line moves the versions it still keeps, and takes the one it prunes', async () => {
    const MINUTE = 60 * 1000
    let now = MADE
    const store = shareRecords(aFakeDb(), () => now)
    const id = 'team-1'
    for (let n = 1; n <= 20; n++) {
      now = new Date(MADE.getTime() + n * MINUTE)
      const expiry = { expiresAt: new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000), publishedAt: now, updatedAt: now }
      expect(await store.publishVersion(id, aPublish(n, expiry), n === 1 ? null : n - 1, 20)).toBe('ok')
    }
    await store.watch(id, LINK, { uid: 'user-2', since: MADE, lastSeenVersion: 20, expiresAt: (await store.get(id))!.expiresAt })
    await store.putHook(id, LINK, { ...aHook(1), expiresAt: (await store.get(id))!.expiresAt })
    now = new Date(MADE.getTime() + 40 * MINUTE)
    const renewed = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000)

    expect(await store.publishVersion(id, aPublish(21, { expiresAt: renewed, publishedAt: now, updatedAt: now }), 20, 20)).toBe('ok')

    const kept = await store.versions(id, LINK)
    expect(kept.map((one) => one.n)).toEqual(Array.from({ length: 20 }, (_, at) => at + 2))
    expect(kept.every((one) => one.expiresAt.getTime() === renewed.getTime())).toBe(true)
    expect((await store.watchers(id))[0]?.expiresAt).toEqual(renewed)
    expect((await store.hooks(id, LINK))[0]?.expiresAt).toEqual(renewed)
  })

  it('adjustIfKept says no where the doc is gone, and writes nothing', async () => {
    const store = shareRecords(aFakeDb(), () => MADE)
    const id = 'team-1'

    const said = await store.adjustIfKept({ name: id, sub: 'hooks', doc: '1' }, (data) => ({ ...data, failures: 9 }))

    expect(said).toBe(false)
    expect(await store.hooks(id, LINK)).toEqual([])
  })

  it('adjustIfKept writes the changed doc where it is still there, and keeps the rest of it', async () => {
    const store = shareRecords(aFakeDb(), () => MADE)
    const id = 'team-1'
    await store.put(id, LINK)
    await store.putHook(id, LINK, aHook(1))

    const said = await store.adjustIfKept({ name: id, sub: 'hooks', doc: '1' }, (data) => ({ ...data, failures: 2 }))

    expect(said).toBe(true)
    expect(await store.hooks(id, LINK)).toEqual([{ ...aHook(1), failures: 2 }])
  })

  it('adjustIfKept leaves a watcher gone, and moves the last seen where they still watch', async () => {
    const store = shareRecords(aFakeDb(), () => MADE)
    const id = 'team-1'
    await store.put(id, LINK)
    const watcher = { uid: 'user-2', since: MADE, lastSeenVersion: 1, expiresAt: LINK_EXPIRES }
    await store.watch(id, LINK, watcher)

    // A watcher who stopped while the ask was on its way is not written back.
    await store.unwatch(id, 'user-2', LINK)
    await store.setLastSeen(id, 'user-2', 4, LINK)
    expect(await store.watchers(id)).toEqual([])

    // Where they still watch, the last seen moves and the rest of the doc stands.
    await store.watch(id, LINK, watcher)
    await store.setLastSeen(id, 'user-2', 4, LINK)
    expect(await store.watchers(id)).toEqual([{ ...watcher, lastSeenVersion: 4 }])
  })

  it('a hook is kept and given back whole, url and all', async () => {
    const store = shareRecords(aFakeDb(), () => MADE)
    const id = 'team-1'
    await store.put(id, LINK)
    const hook = aHook(1)

    await store.putHook(id, LINK, hook)
    const kept = await store.hooks(id, LINK)

    expect(kept).toEqual([hook])
    expect(kept[0]!.url).toBe(hook.url)
    expect(kept[0]!.createdAt).toBeInstanceOf(Date)
  })

  it('taking a hook away removes it, and says nothing where it was already gone', async () => {
    const store = shareRecords(aFakeDb(), () => MADE)
    const id = 'team-1'
    await store.put(id, LINK)
    await store.putHook(id, LINK, aHook(1))
    await store.putHook(id, LINK, aHook(2))

    await store.deleteHook(id, LINK, 1)
    expect((await store.hooks(id, LINK)).map((one) => one.n)).toEqual([2])

    await store.deleteHook(id, LINK, 9)
    expect((await store.hooks(id, LINK)).map((one) => one.n)).toEqual([2])
  })

  it('hooks are listed in the order they were added, whatever order they were written in', async () => {
    const store = shareRecords(aFakeDb(), () => MADE)
    const id = 'team-1'
    await store.put(id, LINK)

    await store.putHook(id, LINK, aHook(3))
    await store.putHook(id, LINK, aHook(1))
    await store.putHook(id, LINK, aHook(2))

    expect((await store.hooks(id, LINK)).map((one) => one.n)).toEqual([1, 2, 3])
  })

  it('deleting a team link takes its channels', async () => {
    const store = shareRecords(aFakeDb(), () => MADE)
    const id = 'team-1'
    await store.put(id, LINK)
    await store.putHook(id, LINK, aHook(1))
    await store.putHook(id, LINK, aHook(2))

    await store.deleteTeam(id, LINK)

    expect(await store.hooks(id, LINK)).toEqual([])
  })

  it('a landing written on a publish is read back on the link and the version, and none reads as none', async () => {
    const store = shareRecords(aFakeDb(), () => MADE)
    const id = 'team-landing'
    await store.publishVersion(id, aPublish(1), null, 20)
    expect((await store.get(id))?.landing).toBeUndefined()
    expect((await store.versions(id, LINK))[0]?.landing).toBeUndefined()

    const landing = { diagram: 'top', block: 'queue1' }
    await store.publishVersion(id, aPublish(2, { landing }), 1, 20)
    expect((await store.get(id))?.landing).toEqual(landing)
    expect((await store.versions(id, LINK))[1]?.landing).toEqual(landing)
  })
})

it('preserves named and unreadable access through a direct store round trip', async () => {
  const store = shareRecords(aFakeDb(), () => MADE)
  for (const access of [{ audience: 'named' as const, readers: [], publishers: [], changes: [] }, null]) {
    await store.put('restricted', { ...LINK, access })
    const saved = (await store.get('restricted'))!
    expect(saved.access).toEqual(access)
    expect(await store.feedback(saved, { uid: 'other', email: 'other@example.com' }, 'tasks')).toBe(false)
  }
})
