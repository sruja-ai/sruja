import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { Firestore } from '@google-cloud/firestore'
import { LIMIT, firestoreLimiter } from './firestoreLimiter.ts'

/*
 * The limiter is tried out against the Firestore emulator, the way it is run in production: one document per address
 * per minute, counted in a transaction. Without an emulator these say so and do nothing, so a machine with no emulator
 * still runs the rest of the suite.
 */

const on = process.env.FIRESTORE_EMULATOR_HOST !== undefined
const noted = on ? 'against the emulator' : 'skipped: FIRESTORE_EMULATOR_HOST is not set'
const KEY = 'test-hash-key'

describe(`upload limiter ${noted}`, () => {
  it.runIf(on)('lets twenty shares through from one address in a minute, and stops the twenty-first', async () => {
    const db = new Firestore({ projectId: 'sruja-share-test' })
    const limiter = firestoreLimiter(db, () => Date.UTC(2026, 11, 12, 9, 30), KEY)
    const key = `test-${Date.now()}`

    for (let at = 0; at < LIMIT; at++) {
      expect((await limiter.limit({ key })).success, `share ${at + 1}`).toBe(true)
    }
    expect((await limiter.limit({ key })).success).toBe(false)
    await db.terminate()
  })

  it.runIf(on)('counts each address on its own', async () => {
    const db = new Firestore({ projectId: 'sruja-share-test' })
    const limiter = firestoreLimiter(db, () => Date.UTC(2026, 11, 12, 9, 30), KEY)
    const one = `test-one-${Date.now()}`
    const another = `test-two-${Date.now()}`

    for (let at = 0; at < LIMIT; at++) await limiter.limit({ key: one })

    expect((await limiter.limit({ key: another })).success).toBe(true)
    await db.terminate()
  })

  it.runIf(on)('starts a new count when the minute turns', async () => {
    const db = new Firestore({ projectId: 'sruja-share-test' })
    const key = `test-turn-${Date.now()}`
    const early = firestoreLimiter(db, () => Date.UTC(2026, 11, 12, 9, 30), KEY)
    const later = firestoreLimiter(db, () => Date.UTC(2026, 11, 12, 9, 31), KEY)

    for (let at = 0; at < LIMIT; at++) await early.limit({ key })

    expect((await later.limit({ key })).success).toBe(true)
    await db.terminate()
  })

  it.runIf(on)('names the count with an HMAC of the address, not the address itself', async () => {
    const db = new Firestore({ projectId: 'sruja-share-test' })
    const limiter = firestoreLimiter(db, () => Date.UTC(2026, 11, 12, 9, 30), KEY)
    const address = `203.0.113.9-${Date.now()}`
    await limiter.limit({ key: address })

    const kept = await db.collection('uploadCounts').get()
    const names = kept.docs.map((document) => document.id)
    expect(names.some((name) => name.includes(address))).toBe(false)
    const wanted = createHmac('sha256', KEY).update(address).digest('hex')
    expect(names.some((name) => name.startsWith(wanted))).toBe(true)
    await db.terminate()
  })

  it.runIf(on)('stops a key with a named ceiling at that ceiling, while a key without one stops at twenty', async () => {
    const db = new Firestore({ projectId: 'sruja-share-test' })
    const limiter = firestoreLimiter(db, () => Date.UTC(2026, 11, 12, 9, 30), KEY)
    const reads = `test-read-budget-${Date.now()}`
    const writes = `test-write-budget-${Date.now()}`
    const ceiling = 5 * LIMIT

    for (let at = 0; at < LIMIT; at++) await limiter.limit({ key: reads, max: ceiling })
    // Twenty reads in, the key with a ceiling has room; a key without one is full at the same count.
    expect((await limiter.limit({ key: reads, max: ceiling })).success).toBe(true)
    for (let at = 0; at < LIMIT; at++) await limiter.limit({ key: writes })
    expect((await limiter.limit({ key: writes })).success).toBe(false)
    expect((await limiter.limit({ key: writes, max: ceiling })).success).toBe(true)

    // Fill the rest of the ceiling, from the twenty-one the count stands at.
    for (let at = LIMIT + 1; at < ceiling; at++) await limiter.limit({ key: reads, max: ceiling })
    expect((await limiter.limit({ key: reads, max: ceiling })).success).toBe(false)
    // The ceiling is read from each call, never kept: the same key asked without one is past twenty already.
    expect((await limiter.limit({ key: reads })).success).toBe(false)
    await db.terminate()
  })

  it.runIf(on)('keeps the expiry as a Timestamp, so the TTL policy can take the count away', async () => {
    const db = new Firestore({ projectId: 'sruja-share-test' })
    const limiter = firestoreLimiter(db, () => Date.UTC(2026, 11, 12, 9, 30), KEY)
    const key = `test-expire-${Date.now()}`
    await limiter.limit({ key })

    const minute = Math.floor(Date.UTC(2026, 11, 12, 9, 30) / 60_000)
    const name = createHmac('sha256', KEY).update(key).digest('hex')
    const kept = await db.collection('uploadCounts').doc(`${name}-${minute}`).get()
    const expireAt = kept.data()?.expireAt
    // A Date is stored as a Timestamp. A string here would leave the document forever.
    expect(expireAt).toBeTruthy()
    expect(typeof expireAt).not.toBe('string')
    expect((expireAt as { toDate?: () => Date }).toDate?.() ?? expireAt).toBeInstanceOf(Date)
    await db.terminate()
  })
})

describe('when the count cannot be read', () => {
  it('allows a share rather than stop sharing', async () => {
    const limiter = firestoreLimiter(
      {
        runTransaction: async () => {
          throw new Error('no line')
        },
      } as unknown as Firestore,
      () => Date.UTC(2026, 11, 12, 9, 30),
    )

    expect((await limiter.limit({ key: 'anything' })).success).toBe(true)
  })
})
