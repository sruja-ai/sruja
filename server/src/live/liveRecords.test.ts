import { describe, expect, it } from 'vitest'
import { LIVE_LIMITS, type LiveChange } from '../../../src/io/liveSession.ts'
import { SHARE_MAX_BYTES } from '../../../src/io/shareProtocol.ts'
import { aFakeDb } from '../../test/shareDb.ts'
import { isNewer, stampOf } from './liveDb.ts'
import { LIVE_COLLECTION, askForSnapshot, endSession, readBase, readLink, readSession, renewLease, sessionOf, startSession, writeFrame } from './liveRecords.ts'

/* The two documents a live session is, beside the links: started, written, ended and read on the fake database. */

const START = Date.UTC(2026, 11, 27)
const DAY = 86_400_000
const LINK = 'live000000000001'
const BASE = `${LINK}:base`

const lease = LIVE_LIMITS.leaseSeconds * 1000
const changes = (n: number) => ({ ok: true as const, n, changes: [{ op: 'move' as const, layout: { a: { x: n, y: 0, w: 1, h: 1 } } }] })
const snapshot = (n: number) => ({ ok: true as const, n, snapshot: `{"version":1,"n":${n}}` })

async function world() {
  let at = START
  const db = aFakeDb()
  const now = () => new Date(at)
  const start = (writer: string, madeAt = new Date(START)) => startSession(db, LINK, madeAt, 'ana', writer, now(), lease)
  const frame = (writer: string, kept: { ok: true; n: number; snapshot?: string; changes?: LiveChange[] }) => writeFrame(db, LINK, { writer }, kept, now(), lease)
  const stored = async () => (await db.collection(LIVE_COLLECTION).doc(LINK).get()).data?.()
  const base = async () => (await db.collection(LIVE_COLLECTION).doc(BASE).get()).data?.()
  return { db, now, start, frame, stored, base, wait: (ms: number) => { at += ms } }
}

describe('the session documents', () => {
  it('starts a session for the owner of a live link, and refuses a second writer while the lease holds', async () => {
    const { start, stored, base, db } = await world()
    const first = await start('writer-1')
    expect(first).toMatchObject({ ownerUid: 'ana', writer: 'writer-1', n: 0, count: 0, baseN: 0, wantBase: false, recent: [], linkMadeAt: new Date(START), expiresAt: new Date(START + lease) })
    expect((first as { id: string }).id).toMatch(/^[0-9a-f-]{36}$/)
    expect(await start('writer-2')).toBe('taken')
    expect(await readSession(db, LINK)).toEqual(first)
    // The session document holds no token and no diagram, and there is no snapshot yet.
    expect(Object.keys((await stored())!).sort()).toEqual(['baseN', 'controlGen', 'count', 'expiresAt', 'id', 'linkMadeAt', 'n', 'ownerUid', 'recentJson', 'startedAt', 'wantBase', 'writer'])
    expect(await base()).toBeUndefined()
    // The same writer, on the link as it was, starts its session again.
    expect(await start('writer-1')).toMatchObject({ writer: 'writer-1', n: 0 })
    expect(await readSession(db, LINK)).toMatchObject({ n: 0 })
  })

  it('knows a link only by its time and owner, which every session carries: the store is never asked for the link', async () => {
    const { start, stored, wait } = await world()
    await start('writer-1', new Date(START + DAY))
    expect(await stored()).toMatchObject({ linkMadeAt: new Date(START + DAY), ownerUid: 'ana' })
    // A link made again under the id is another one, and the session says so by its time. Its writer takes over once
    // the earlier session's lease has run out, as a new link's writer would.
    wait(lease + 1)
    await start('writer-2', new Date(START + 2 * DAY))
    expect(await stored()).toMatchObject({ linkMadeAt: new Date(START + 2 * DAY), writer: 'writer-2' })
  })

  it('takes over a session whose lease ran out', async () => {
    const { start, stored, wait, now } = await world()
    await start('writer-1')
    wait(lease + 1)
    expect(await start('writer-2')).toMatchObject({ writer: 'writer-2', n: 0 })
    expect(await stored()).toMatchObject({ expiresAt: new Date(now().getTime() + lease) })
  })

  it('keeps a snapshot as the base of its own document and the last ring of changes after it, and ends a session past its limits', async () => {
    const { start, frame, stored, base, wait, db, now } = await world()
    await start('writer-1')
    expect(await frame('writer-1', snapshot(1))).toBe('ok')
    for (let n = 2; n <= 20; n++) expect(await frame('writer-1', changes(n))).toBe('ok')
    const doc = (await stored())!
    expect(doc).toMatchObject({ n: 20, baseN: 1, count: 20, wantBase: false })
    expect(JSON.parse(doc.recentJson as string).map((one: { n: number }) => one.n)).toEqual([5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20])
    expect(await base()).toEqual({ id: doc.id, n: 1, baseJson: '{"version":1,"n":1}', expiresAt: new Date(START + DAY) })
    const whole = (await readSession(db, LINK))!
    expect(whole.recent).toHaveLength(LIVE_LIMITS.ring)
    expect(whole.base).toEqual({ id: doc.id, n: 1, diagram: { version: 1, n: 1 } })
    expect(await readBase(db, LINK)).toEqual({ id: doc.id, n: 1, diagram: { version: 1, n: 1 } })
    // Only the writer keeps the session.
    expect(await frame('writer-2', changes(21))).toBe('gone')
    expect(await frame('writer-1', snapshot(21))).toBe('ok')
    expect(await stored()).toMatchObject({ n: 21, baseN: 21, count: 21, recentJson: '[]' })
    expect(await base()).toMatchObject({ n: 21, baseJson: '{"version":1,"n":21}' })
    // Past its minutes, the next frame ends the session instead of being kept, and leaves no snapshot behind. The lease
    // is moved forward first, as a writer's instance keeps it: an ended lease is a session ended for another reason.
    wait(LIVE_LIMITS.minutes * 60_000)
    await db.collection(LIVE_COLLECTION).doc(LINK).set({ ...(await stored()), expiresAt: new Date(now().getTime() + lease) })
    expect(await frame('writer-1', changes(22))).toBe('limit')
    expect(await stored()).toMatchObject({ end: 'limit', endedAt: new Date(START + LIVE_LIMITS.minutes * 60_000), n: 21, recentJson: '[]' })
    expect(await base()).toBeUndefined()
  })

  it('keeps the ring within a bound of bytes as well as of frames, so the watched document stays small', async () => {
    const { start, frame, stored } = await world()
    await start('writer-1')
    await frame('writer-1', snapshot(1))
    // Six kilobytes a frame: sixteen of them are past the ring's bound of bytes, well within its bound of frames.
    const words = 'x'.repeat(6000)
    for (let n = 2; n <= 17; n++) expect(await frame('writer-1', { ok: true, n, changes: [{ op: 'edit', node: { id: 'a', notes: words } }] })).toBe('ok')
    const ring = JSON.parse((await stored())!.recentJson as string) as { n: number }[]
    expect(ring.length).toBeLessThan(LIVE_LIMITS.ring)
    expect(ring.at(-1)!.n).toBe(17)
    expect(ring.map((one) => one.n)).toEqual(Array.from({ length: ring.length }, (_, i) => 18 - ring.length + i))
    expect(Buffer.byteLength((await stored())!.recentJson as string, 'utf8')).toBeLessThanOrEqual(LIVE_LIMITS.ringBytes)
    // A frame on its own past half the bound is still kept with what fits beside it, and the bound holds.
    expect(await frame('writer-1', { ok: true, n: 18, changes: [{ op: 'edit', node: { id: 'a', notes: 'y'.repeat(30_000) } }] })).toBe('ok')
    const after = JSON.parse((await stored())!.recentJson as string) as { n: number }[]
    expect(after.at(-1)!.n).toBe(18)
    expect(after.length).toBeGreaterThan(1)
    expect(after.map((one) => one.n)).toEqual(Array.from({ length: after.length }, (_, i) => 19 - after.length + i))
    expect(Buffer.byteLength((await stored())!.recentJson as string, 'utf8')).toBeLessThanOrEqual(LIVE_LIMITS.ringBytes)
  })

  it('ends a session at its limit of frames, leaving no snapshot behind', async () => {
    const { start, frame, stored, base, db } = await world()
    await start('writer-1')
    await frame('writer-1', snapshot(1))
    // The count is written on the document, so the limit is reached without sending every frame.
    await db.collection(LIVE_COLLECTION).doc(LINK).set({ ...(await stored()), count: LIVE_LIMITS.frames })
    expect(await frame('writer-1', changes(2))).toBe('limit')
    expect(await stored()).toMatchObject({ end: 'limit', n: 1 })
    expect(await base()).toBeUndefined()
  })

  it('does not revive a session whose lease ran out', async () => {
    const { db, start, frame, stored, base, wait, now } = await world()
    const session = (await start('writer-1')) as { id: string }
    await frame('writer-1', snapshot(1))
    wait(lease + 1)
    // Neither a renewal nor a frame brings back a lease that has run out: the writer's instance stopped keeping it.
    const before = await stored()
    expect(await renewLease(db, LINK, 'writer-1', now(), lease)).toBe(false)
    expect(await stored()).toEqual(before)
    expect(await frame('writer-1', changes(2))).toBe('lease')
    expect(await stored()).toMatchObject({ id: session.id, end: 'lease', endedAt: now(), n: 1, recentJson: '[]' })
    expect(await base()).toBeUndefined()
    expect(await renewLease(db, LINK, 'writer-1', now(), lease)).toBe(false)
    expect(await frame('writer-1', changes(2))).toBe('gone')
  })

  it('keeps the largest snapshot and the largest ring of changes under Firestore’s one-megabyte document limit', async () => {
    const { start, frame, stored, base } = await world()
    await start('writer-1')
    // A character of three bytes: the largest snapshot the service accepts, in bytes.
    const snapshotJson = JSON.stringify({ nodes: [{ id: 'a', name: '你'.repeat(Math.floor((SHARE_MAX_BYTES - 100) / 3)) }] })
    expect(Buffer.byteLength(snapshotJson, 'utf8')).toBeLessThanOrEqual(SHARE_MAX_BYTES)
    expect(await frame('writer-1', { ok: true, n: 1, snapshot: snapshotJson })).toBe('ok')
    expect(Buffer.byteLength(JSON.stringify(await base()), 'utf8')).toBeLessThan(1024 * 1024)
    // And the largest changes, as many as the ring keeps: the session document stays small under its own bound.
    const biggest = [{ op: 'edit', node: { id: 'a', name: '你'.repeat(Math.floor((LIVE_LIMITS.changesBytes - 100) / 3)) } }] as LiveChange[]
    expect(Buffer.byteLength(JSON.stringify(biggest), 'utf8')).toBeLessThanOrEqual(LIVE_LIMITS.changesBytes)
    for (let n = 2; n <= LIVE_LIMITS.ring + 1; n++) expect(await frame('writer-1', { ok: true, n, changes: biggest })).toBe('ok')
    expect(Buffer.byteLength(JSON.stringify(await stored()), 'utf8')).toBeLessThan(1024 * 1024)
    expect(Buffer.byteLength((await stored())!.recentJson as string, 'utf8')).toBeLessThanOrEqual(LIVE_LIMITS.ringBytes)
  })

  it('ends only for the writer, or for a lease that ran out, and leaves no diagram behind', async () => {
    const { db, start, frame, stored, base, wait } = await world()
    const first = (await start('writer-1')) as { id: string }
    await frame('writer-1', snapshot(1))
    expect(await endSession(db, LINK, { writer: 'writer-2' }, 'owner', new Date(START))).toBe(false)
    expect(await endSession(db, LINK, { writer: 'writer-1', id: 'another' }, 'owner', new Date(START))).toBe(false)
    expect(await endSession(db, LINK, { leaseOut: true }, 'lease', new Date(START))).toBe(false)
    expect(await stored()).toMatchObject({ n: 1 })
    expect(await base()).toBeDefined()
    // Another instance finds the lease run out, whoever held it.
    wait(lease + 1)
    expect(await endSession(db, LINK, { leaseOut: true }, 'lease', new Date(START + lease + 1))).toBe(true)
    const ended = (await stored())!
    expect(ended).toMatchObject({ end: 'lease', endedAt: new Date(START + lease + 1), expiresAt: new Date(START + lease + 1 + DAY), recentJson: '[]' })
    expect(await base()).toBeUndefined()
    expect(await readSession(db, LINK)).toMatchObject({ end: 'lease' })
    expect((await readSession(db, LINK))!.base).toBeUndefined()
    // Ended once, it stays as it ended.
    expect(await endSession(db, LINK, { writer: 'writer-1', id: first.id }, 'owner', new Date(START + lease + 2))).toBe(false)
    expect(await frame('writer-1', changes(2))).toBe('gone')
    expect(await askForSnapshot(db, LINK, first.id, new Date(START + lease + 2))).toBe(false)
    expect(await renewLease(db, LINK, 'writer-1', new Date(START + lease + 2), lease)).toBe(false)
  })

  it('renews the lease only for the writer, and asks for a snapshot once until one comes', async () => {
    const { db, start, frame, stored, wait, now } = await world()
    const session = (await start('writer-1')) as { id: string }
    await frame('writer-1', snapshot(1))
    wait(1000)
    expect(await renewLease(db, LINK, 'writer-2', now(), lease)).toBe(false)
    expect(await renewLease(db, LINK, 'writer-1', now(), lease)).toBe(true)
    expect((await stored())!.expiresAt).toEqual(new Date(START + 1000 + lease))
    expect(await askForSnapshot(db, LINK, 'another', now())).toBe(false)
    expect(await askForSnapshot(db, LINK, session.id, now())).toBe(true)
    expect(await askForSnapshot(db, LINK, session.id, now())).toBe(false)
    expect(await stored()).toMatchObject({ wantBase: true })
    await frame('writer-1', snapshot(2))
    expect(await stored()).toMatchObject({ wantBase: false, baseN: 2 })
    // A frame of changes leaves the request standing.
    expect(await askForSnapshot(db, LINK, session.id, now())).toBe(true)
    await frame('writer-1', changes(3))
    expect(await stored()).toMatchObject({ wantBase: true, n: 3 })
  })

  it('reads the link with the version that tells one state of it from the next, a missing link included', async () => {
    const db = aFakeDb()
    const { record: none, version: before } = await readLink(db, 'live000000000001')
    expect(none).toBeNull()
    expect(before).not.toBe('')
    const link = { mode: 'team', ownerUid: 'ana', teamDomain: 'example.org', createdAt: new Date(START), expiresAt: new Date(START + 30 * DAY), diagramJson: '{"version":1}' }
    await db.collection('shares').doc('live000000000001').set(link)
    const first = await readLink(db, 'live000000000001')
    expect(first.record).toMatchObject({ id: 'live000000000001', mode: 'team', ownerUid: 'ana' })
    expect(isNewer(first.version, before)).toBe(true)
    await db.collection('shares').doc('live000000000001').set({ ...link, ownerUid: 'ben' })
    const second = await readLink(db, 'live000000000001')
    expect(second.record).toMatchObject({ ownerUid: 'ben' })
    expect(isNewer(second.version, first.version)).toBe(true)
    await db.collection('shares').doc('live000000000001').delete()
    const gone = await readLink(db, 'live000000000001')
    expect(gone.record).toBeNull()
    expect(isNewer(gone.version, second.version)).toBe(true)
  })

  it('reads a version as Firestore writes it, in an order that sorts', () => {
    // A Timestamp: twelve digits of seconds, then nine digits of nanoseconds, so digit boundaries sort chronologically.
    expect(stampOf({ seconds: 5, nanoseconds: 7 })).toBe('000000000005.000000007')
    expect(stampOf({ _seconds: 5, _nanoseconds: 1_000_000_000 - 1 })).toBe('000000000005.999999999')
    expect(isNewer(stampOf({ _seconds: 5, _nanoseconds: 1_000_000_000 - 1 }), stampOf({ seconds: 5, nanoseconds: 7 }))).toBe(true)
    expect(isNewer(stampOf({ seconds: 6, nanoseconds: 0 }), stampOf({ _seconds: 5, _nanoseconds: 1_000_000_000 - 1 }))).toBe(true)
    expect(isNewer(stampOf({ seconds: 10, nanoseconds: 0 }), stampOf({ seconds: 9, nanoseconds: 999_999_999 }))).toBe(true)
    expect(isNewer(stampOf({ seconds: 1_000_000_000, nanoseconds: 0 }), stampOf({ seconds: 999_999_999, nanoseconds: 999_999_999 }))).toBe(true)
    // Anything else with a date: to the millisecond.
    expect(stampOf({ toDate: () => new Date(5007) })).toBe('000000000005.007000000')
    expect(stampOf(undefined)).toBe('')
    expect(stampOf(null)).toBe('')
    expect(isNewer(stampOf({ _seconds: 0, _nanoseconds: 1 }), '')).toBe(true)
  })

  it('reads nothing from a document that is not a session, and a watch is given the ring but never the snapshot', async () => {
    expect(sessionOf(null)).toBeNull()
    expect(sessionOf({})).toBeNull()
    expect(sessionOf({ id: 'x', ownerUid: 'a', n: 1 })).toBeNull()
    expect(sessionOf({ id: 'x', ownerUid: 'a', n: 1, baseN: 1, recentJson: '{' })).toBeNull()
    expect(sessionOf({ id: 'x', ownerUid: 'a', n: 1, baseN: 1, recentJson: '[{"n":2}, {"changes":[]}]', end: 'nonsense' })).toMatchObject({ n: 1, recent: [] })
    const { db, start, frame } = await world()
    await start('w')
    await frame('w', snapshot(1))
    const seen = await new Promise<Record<string, unknown> | null>((resolve) => db.watch(LIVE_COLLECTION, LINK, resolve, () => {}))
    // The whole session document, with the ring on it; the snapshot is a document of its own, read once per snapshot.
    expect(Object.keys(seen!).sort()).toEqual(['baseN', 'controlGen', 'count', 'expiresAt', 'id', 'linkMadeAt', 'n', 'ownerUid', 'recentJson', 'startedAt', 'wantBase', 'writer'])
  })
})
