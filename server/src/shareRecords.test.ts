import { describe, expect, it } from 'vitest'
import { Firestore, Timestamp } from '@google-cloud/firestore'
import { shareRecords } from './shareRecords.ts'
import type { ShareRecord } from './shareRecords.ts'

/*
 * `shares/{id}` is tried out against the Firestore emulator the way it is run in production. Without an emulator these
 * say so and do nothing. The TTL field is held to a Timestamp: a string here would leave the document forever.
 */

const on = process.env.FIRESTORE_EMULATOR_HOST !== undefined
const noted = on ? 'against the emulator' : 'skipped: FIRESTORE_EMULATOR_HOST is not set'

const MADE = new Date(Date.UTC(2026, 11, 12, 9, 30))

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
})
