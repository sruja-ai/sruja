import { describe, expect, it } from 'vitest'
import { Firestore, Timestamp } from '@google-cloud/firestore'
import { shareRecords } from './shareRecords.ts'
import type { Hook, ShareDb, ShareDoc, ShareRecord, TeamVersion } from './shareRecords.ts'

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

describe(`share records ${noted}`, () => {
  it.runIf(on)('keeps what is put and gives the same record back', async () => {
    const db = new Firestore({ projectId: 'sruja-share-test' })
    const store = shareRecords(db)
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
    const store = shareRecords(db)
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
    const store = shareRecords(db)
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
    const store = shareRecords(db)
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
    const store = shareRecords(db)
    const id = `gone-${Date.now()}`
    await store.put(id, aShare())

    await store.delete(id)
    expect(await store.get(id)).toBeNull()
    await store.delete(id)
    await db.terminate()
  })

  it.runIf(on)('two publishes standing on the same version let one through and tell the other stale', async () => {
    const db = new Firestore({ projectId: 'sruja-share-test' })
    const store = shareRecords(db)
    const id = `race-${Date.now()}`
    await store.publishVersion(id, aPublish(1), null, 20)

    // Both transactions read, check and write from the same previousN. The first moves the link to version 2; the
    // second, asked the same thing, reads the link inside its own transaction, finds version 2 where it stood on
    // 1, and is told stale rather than writing a second version 2 over the first.
    const first = await store.publishVersion(id, aPublish(2), 1, 20)
    const second = await store.publishVersion(id, aPublish(2, { diagramJson: JSON.stringify({ name: 'racing', blocks: [] }) }), 1, 20)

    expect(first).toBe('ok')
    expect(second).toBe('stale')
    expect((await store.get(id))?.version).toBe(2)
    expect((await store.versions(id)).map((one) => one.n)).toEqual([1, 2])
    await db.terminate()
  })
})

/*
 * The version methods run against a fake db, so these run without an emulator. The fake keeps every document in one
 * map keyed by its whole path: `runTransaction` applies `tx.set` and `tx.delete` to that map right away, and
 * `collectionGroup` scans every collection path that ends in the name.
 */

/** A fake doc carries the whole path it was made for, which the ShareDoc face does not speak of. */
type FakeDoc = ShareDoc & { key: string }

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
function aPublish(version: number, over: Partial<Omit<ShareRecord, 'id'>> = {}): Omit<ShareRecord, 'id'> & { publishedBy: string } {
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
    ...over,
  }
}

/** A fake db. `txGot` — when given — collects the whole path of every doc a transaction read through `tx.get`. */
function aFakeDb(txGot?: string[]): ShareDb {
  const docs = new Map<string, Record<string, unknown>>()
  /** Every document of one collection path, keyed by its last path segment. */
  const under = (path: string) =>
    [...docs.entries()]
      .filter(([key]) => key.startsWith(`${path}/`) && !key.slice(path.length + 1).includes('/'))
      .map(([key, data]) => ({ id: key.slice(path.length + 1), data }))
  const matches = (data: Record<string, unknown>, field: string, op: string, value: unknown) => {
    const kept = data[field]
    if (op === '==') return kept === value
    if (typeof kept !== 'number' || typeof value !== 'number') return false
    if (op === '<') return kept < value
    if (op === '<=') return kept <= value
    if (op === '>') return kept > value
    if (op === '>=') return kept >= value
    return false
  }
  const only = (data: Record<string, unknown>, fields: string[]) => {
    const picked: Record<string, unknown> = {}
    for (const field of fields) picked[field] = data[field]
    return picked
  }
  /** The fake's docs remember their whole path, so the transaction ops can find them in the map. */
  const makeDoc = (path: string, id: string): FakeDoc => {
    const key = `${path}/${id}`
    return {
      key,
      async get() {
        const data = docs.get(key)
        return data === undefined ? { exists: false } : { exists: true, data: () => data }
      },
      async set(data: Record<string, unknown>) {
        docs.set(key, data)
      },
      async delete() {
        docs.delete(key)
      },
    }
  }

  const db: ShareDb = {
    collection(name: string) {
      return {
        doc: (id: string) => makeDoc(name, id),
        async get() {
          return { docs: under(name).map(({ id, data }) => ({ id, data: () => data })) }
        },
        select(...fields: string[]) {
          return {
            where: (field: string, op: string, value: unknown) => ({
              async get() {
                return {
                  docs: under(name)
                    .filter(({ data }) => matches(data, field, op, value))
                    .map(({ id, data }) => ({ id, data: () => only(data, fields) })),
                }
              },
            }),
          }
        },
        where: (field: string, op: string, value: unknown) => ({
          async get() {
            return {
              docs: under(name)
                .filter(({ data }) => matches(data, field, op, value))
                .map(({ id, data }) => ({ id, data: () => data })),
            }
          },
        }),
      }
    },
    collectionGroup(name: string) {
      return {
        where: (field: string, op: string, value: unknown) => ({
          async get() {
            const found = [...docs.entries()]
              .map(([key, data]) => ({ parts: key.split('/'), data }))
              .filter(({ parts, data }) => parts[parts.length - 2] === name && matches(data, field, op, value))
              .map(({ parts, data }) => ({
                id: parts[parts.length - 1]!,
                data: () => data,
                ref: { parent: { parent: { id: parts[parts.length - 3]! } } },
              }))
            return { docs: found }
          },
        }),
      }
    },
    async runTransaction(fn) {
      return fn({
        // Reads go through here like the writes do: the fake applies the writes to `docs` at once, so a read in the
        // same transaction sees what an earlier write in it put down — the way a transaction reads its own writes.
        get: async (doc) => {
          const key = (doc as FakeDoc).key
          txGot?.push(key)
          const data = docs.get(key)
          return data === undefined ? { exists: false } : { exists: true, data: () => data }
        },
        set: async (doc, data) => {
          docs.set((doc as FakeDoc).key, data)
        },
        delete: async (doc) => {
          docs.delete((doc as FakeDoc).key)
        },
      })
    },
  }
  return db
}

describe('share records against a fake db', () => {
  it('appends a version and lists them oldest first', async () => {
    const store = shareRecords(aFakeDb())
    const id = 'team-1'
    const first = aVersion(1)
    const second = aVersion(2)

    await store.appendVersion(id, first)
    await store.appendVersion(id, second)
    const kept = await store.versions(id)

    expect(kept).toEqual([first, second])
    expect(kept[1]!.publishedAt).toBeInstanceOf(Date)
  })

  it('a publish past keep takes the one oldest version out', async () => {
    const store = shareRecords(aFakeDb())
    const id = 'team-1'
    await store.publishVersion(id, aPublish(1), null, 20)
    for (let n = 2; n <= 20; n++) await store.publishVersion(id, aPublish(n), n - 1, 20)

    // The 21st publish stands on version 20, so exactly one id — version 1 — can still be below the keep line.
    await store.publishVersion(id, aPublish(21), 20, 20)
    const kept = await store.versions(id)

    expect(kept).toHaveLength(20)
    // n 2…21: version 1 is gone.
    expect(kept.map((one) => one.n)).toEqual(Array.from({ length: 20 }, (_, at) => at + 2))
  })

  it('an earlier publish prunes nothing past its one old version', async () => {
    const store = shareRecords(aFakeDb())
    const id = 'team-1'
    await store.publishVersion(id, aPublish(1), null, 20)
    for (let n = 2; n <= 21; n++) await store.publishVersion(id, aPublish(n), n - 1, 20)
    expect((await store.versions(id)).map((one) => one.n)).toEqual(Array.from({ length: 20 }, (_, at) => at + 2))

    await store.publishVersion(id, aPublish(22), 21, 20)

    expect((await store.versions(id)).map((one) => one.n)).toEqual(Array.from({ length: 20 }, (_, at) => at + 3))
  })

  it('a publish writes the link and its version at once, and says ok', async () => {
    const store = shareRecords(aFakeDb())
    const id = 'team-1'
    // The link stands at version 1, its history begun the usual way.
    await store.publishVersion(id, aPublish(1), null, 20)

    const said = await store.publishVersion(id, aPublish(2), 1, 20)

    expect(said).toBe('ok')
    expect((await store.get(id))?.version).toBe(2)
    const kept = await store.versions(id)
    expect(kept.map((one) => one.n)).toEqual([1, 2])
    expect(kept[1]!.publishedBy).toBe('maker@example.com')
    expect(kept[1]!.publishedAt).toBeInstanceOf(Date)
  })

  it('a publish standing on an older version is told stale, and nothing is written', async () => {
    const store = shareRecords(aFakeDb())
    const id = 'team-1'
    await store.publishVersion(id, aPublish(1), null, 20)
    await store.publishVersion(id, aPublish(2), 1, 20)

    // Two publishes that read version 1 both stand on it; the second to run finds version 2 live instead.
    const said = await store.publishVersion(id, aPublish(2, { diagramJson: JSON.stringify({ name: 'racing', blocks: [] }) }), 1, 20)

    expect(said).toBe('stale')
    expect((await store.get(id))?.diagramJson).toBe(aPublish(2).diagramJson)
    expect((await store.versions(id)).map((one) => one.n)).toEqual([1, 2])
  })

  it('a publish reads the link through the transaction, on the doc it writes', async () => {
    const gotInTx: string[] = []
    const store = shareRecords(aFakeDb(gotInTx))
    const id = 'team-1'

    await store.publishVersion(id, aPublish(1), null, 20)

    // The read that decides ok or stale went through tx.get on the link doc itself: only a read the transaction
    // made is checked against what else wrote while this one ran.
    expect(gotInTx).toEqual([`shares/${id}`])
  })

  it('the last-seen bookkeeping reads its doc through the transaction too', async () => {
    const gotInTx: string[] = []
    const store = shareRecords(aFakeDb(gotInTx))
    const id = 'team-1'
    await store.watch(id, { uid: 'user-2', email: 'mate@example.com', since: MADE, lastSeenVersion: 1, expiresAt: LINK_EXPIRES })

    await store.setLastSeen(id, 'user-2', 4)

    expect(gotInTx).toEqual([`shares/${id}/watchers/user-2`])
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
    const store = shareRecords(aFakeDb())
    const id = 'team-1'
    await store.put(id, aPublish(1))

    const said = await store.publishVersion(id, aPublish(1), null, 20)

    expect(said).toBe('stale')
    expect(await store.versions(id)).toEqual([])
  })

  it('deleting a team link takes its versions', async () => {
    const store = shareRecords(aFakeDb())
    const id = 'team-1'
    await store.put(id, aShare({ mode: 'team', teamDomain: 'example.com' }))
    await store.appendVersion(id, aVersion(1))
    await store.appendVersion(id, aVersion(2))

    await store.deleteTeam(id)

    expect(await store.versions(id)).toEqual([])
    expect(await store.get(id)).toBeNull()
  })

  it('deleting a team link takes its watchers', async () => {
    const store = shareRecords(aFakeDb())
    const id = 'team-1'
    await store.put(id, aShare({ mode: 'team', teamDomain: 'example.com' }))
    await store.watch(id, { uid: 'user-2', email: 'mate@example.com', since: MADE, lastSeenVersion: 1, expiresAt: LINK_EXPIRES })
    await store.watch(id, { uid: 'user-3', email: 'reader@example.com', since: MADE, lastSeenVersion: 1, expiresAt: LINK_EXPIRES })

    await store.deleteTeam(id)

    expect(await store.watchers(id)).toEqual([])
    expect((await store.watchingFor('user-2')).some((one) => one.id === id)).toBe(false)
  })

  it('toData keeps version, note, summary and publishedAt on the link record', async () => {
    const store = shareRecords(aFakeDb())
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
    const store = shareRecords(aFakeDb())
    const id = 'team-1'
    await store.watch(id, { uid: 'user-2', email: 'mate@example.com', since: MADE, lastSeenVersion: 1, expiresAt: LINK_EXPIRES })

    await store.watch(id, { uid: 'user-2', email: 'mate@example.com', since: new Date(MADE.getTime() + 5000), lastSeenVersion: 3, expiresAt: LINK_EXPIRES })
    const kept = await store.watchers(id)

    expect(kept).toEqual([{ uid: 'user-2', email: 'mate@example.com', since: MADE, lastSeenVersion: 3, expiresAt: LINK_EXPIRES }])
  })

  it('unwatch takes the watcher away, and says nothing when they were already gone', async () => {
    const store = shareRecords(aFakeDb())
    const id = 'team-1'
    await store.watch(id, { uid: 'user-2', email: 'mate@example.com', since: MADE, lastSeenVersion: 1, expiresAt: LINK_EXPIRES })

    await store.unwatch(id, 'user-2')
    expect(await store.watchers(id)).toEqual([])

    await store.unwatch(id, 'user-2')
    expect(await store.watchers(id)).toEqual([])
  })

  it('last seen moves the watcher, and says nothing for a stranger', async () => {
    const store = shareRecords(aFakeDb())
    const id = 'team-1'
    await store.watch(id, { uid: 'user-2', email: 'mate@example.com', since: MADE, lastSeenVersion: 1, expiresAt: LINK_EXPIRES })

    // Someone who does not watch the link leaves nothing behind and changes nothing.
    await store.setLastSeen(id, 'user-9', 9)
    expect(await store.watchers(id)).toEqual([{ uid: 'user-2', email: 'mate@example.com', since: MADE, lastSeenVersion: 1, expiresAt: LINK_EXPIRES }])

    // Moving the last seen leaves the expiry alone: a publish extends the link, not the watcher docs already kept.
    await store.setLastSeen(id, 'user-2', 4)
    expect(await store.watchers(id)).toEqual([{ uid: 'user-2', email: 'mate@example.com', since: MADE, lastSeenVersion: 4, expiresAt: LINK_EXPIRES }])
  })

  it('watchingFor finds the watches of one person, each with its share\u2019s id', async () => {
    const store = shareRecords(aFakeDb())
    await store.watch('team-1', { uid: 'user-2', email: 'mate@example.com', since: MADE, lastSeenVersion: 1, expiresAt: LINK_EXPIRES })
    await store.watch('team-2', { uid: 'user-2', email: 'mate@example.com', since: MADE, lastSeenVersion: 2, expiresAt: LINK_EXPIRES })
    await store.watch('team-1', { uid: 'user-9', email: 'other@example.com', since: MADE, lastSeenVersion: 5, expiresAt: LINK_EXPIRES })

    const mine = await store.watchingFor('user-2')

    expect(mine.map((one) => one.id).sort()).toEqual(['team-1', 'team-2'])
    expect(mine.every((one) => one.watcher.uid === 'user-2')).toBe(true)
  })

  it('a watcher round-trip carries the expiry its link had at the moment they watched', async () => {
    const store = shareRecords(aFakeDb())
    const id = 'team-1'

    await store.watch(id, { uid: 'user-2', email: 'mate@example.com', since: MADE, lastSeenVersion: 1, expiresAt: LINK_EXPIRES })
    const kept = await store.watchers(id)

    expect(kept[0]?.expiresAt).toEqual(LINK_EXPIRES)
    expect(kept[0]?.expiresAt).toBeInstanceOf(Date)
  })

  it('a hook round-trip carries the expiry its link had at the moment it was added', async () => {
    const store = shareRecords(aFakeDb())
    const id = 'team-1'

    await store.putHook(id, aHook(1))
    const kept = await store.hooks(id)

    expect(kept[0]?.expiresAt).toEqual(LINK_EXPIRES)
    expect(kept[0]?.expiresAt).toBeInstanceOf(Date)
  })

  it('adjustIfKept says no where the doc is gone, and writes nothing', async () => {
    const store = shareRecords(aFakeDb())
    const id = 'team-1'

    const said = await store.adjustIfKept({ name: id, sub: 'hooks', doc: '1' }, (data) => ({ ...data, failures: 9 }))

    expect(said).toBe(false)
    expect(await store.hooks(id)).toEqual([])
  })

  it('adjustIfKept writes the changed doc where it is still there, and keeps the rest of it', async () => {
    const store = shareRecords(aFakeDb())
    const id = 'team-1'
    await store.putHook(id, aHook(1))

    const said = await store.adjustIfKept({ name: id, sub: 'hooks', doc: '1' }, (data) => ({ ...data, failures: 2 }))

    expect(said).toBe(true)
    expect(await store.hooks(id)).toEqual([{ ...aHook(1), failures: 2 }])
  })

  it('adjustIfKept leaves a watcher gone, and moves the last seen where they still watch', async () => {
    const store = shareRecords(aFakeDb())
    const id = 'team-1'
    const watcher = { uid: 'user-2', email: 'mate@example.com', since: MADE, lastSeenVersion: 1, expiresAt: LINK_EXPIRES }
    await store.watch(id, watcher)

    // A watcher who stopped while the ask was on its way is not written back.
    await store.unwatch(id, 'user-2')
    await store.setLastSeen(id, 'user-2', 4)
    expect(await store.watchers(id)).toEqual([])

    // Where they still watch, the last seen moves and the rest of the doc stands.
    await store.watch(id, watcher)
    await store.setLastSeen(id, 'user-2', 4)
    expect(await store.watchers(id)).toEqual([{ ...watcher, lastSeenVersion: 4 }])
  })

  it('a hook is kept and given back whole, url and all', async () => {
    const store = shareRecords(aFakeDb())
    const id = 'team-1'
    const hook = aHook(1)

    await store.putHook(id, hook)
    const kept = await store.hooks(id)

    expect(kept).toEqual([hook])
    expect(kept[0]!.url).toBe(hook.url)
    expect(kept[0]!.createdAt).toBeInstanceOf(Date)
  })

  it('taking a hook away removes it, and says nothing where it was already gone', async () => {
    const store = shareRecords(aFakeDb())
    const id = 'team-1'
    await store.putHook(id, aHook(1))
    await store.putHook(id, aHook(2))

    await store.deleteHook(id, 1)
    expect((await store.hooks(id)).map((one) => one.n)).toEqual([2])

    await store.deleteHook(id, 9)
    expect((await store.hooks(id)).map((one) => one.n)).toEqual([2])
  })

  it('hooks are listed in the order they were added, whatever order they were written in', async () => {
    const store = shareRecords(aFakeDb())
    const id = 'team-1'

    await store.putHook(id, aHook(3))
    await store.putHook(id, aHook(1))
    await store.putHook(id, aHook(2))

    expect((await store.hooks(id)).map((one) => one.n)).toEqual([1, 2, 3])
  })

  it('deleting a team link takes its channels', async () => {
    const store = shareRecords(aFakeDb())
    const id = 'team-1'
    await store.put(id, aShare({ mode: 'team', teamDomain: 'example.com' }))
    await store.putHook(id, aHook(1))
    await store.putHook(id, aHook(2))

    await store.deleteTeam(id)

    expect(await store.hooks(id)).toEqual([])
  })

  it('a landing written on a publish is read back on the link and the version, and none reads as none', async () => {
    const store = shareRecords(aFakeDb())
    const id = 'team-landing'
    await store.publishVersion(id, aPublish(1), null, 20)
    expect((await store.get(id))?.landing).toBeUndefined()
    expect((await store.versions(id))[0]?.landing).toBeUndefined()

    const landing = { diagram: 'top', block: 'queue1' }
    await store.publishVersion(id, aPublish(2, { landing }), 1, 20)
    expect((await store.get(id))?.landing).toEqual(landing)
    expect((await store.versions(id))[1]?.landing).toEqual(landing)
  })
})
