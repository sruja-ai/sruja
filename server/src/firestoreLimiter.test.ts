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

describe(`upload limiter ${noted}`, () => {
  it.runIf(on)('lets twenty shares through from one address in a minute, and stops the twenty-first', async () => {
    const db = new Firestore({ projectId: 'sruja-share-test' })
    const limiter = firestoreLimiter(db, () => Date.UTC(2026, 11, 12, 9, 30))
    const key = `test-${Date.now()}`

    for (let at = 0; at < LIMIT; at++) {
      expect((await limiter.limit({ key })).success, `share ${at + 1}`).toBe(true)
    }
    expect((await limiter.limit({ key })).success).toBe(false)
    await db.terminate()
  })

  it.runIf(on)('counts each address on its own', async () => {
    const db = new Firestore({ projectId: 'sruja-share-test' })
    const limiter = firestoreLimiter(db, () => Date.UTC(2026, 11, 12, 9, 30))
    const one = `test-one-${Date.now()}`
    const another = `test-two-${Date.now()}`

    for (let at = 0; at < LIMIT; at++) await limiter.limit({ key: one })

    expect((await limiter.limit({ key: another })).success).toBe(true)
    await db.terminate()
  })

  it.runIf(on)('starts a new count when the minute turns', async () => {
    const db = new Firestore({ projectId: 'sruja-share-test' })
    const key = `test-turn-${Date.now()}`
    const early = firestoreLimiter(db, () => Date.UTC(2026, 11, 12, 9, 30))
    const later = firestoreLimiter(db, () => Date.UTC(2026, 11, 12, 9, 31))

    for (let at = 0; at < LIMIT; at++) await early.limit({ key })

    expect((await later.limit({ key })).success).toBe(true)
    await db.terminate()
  })

  it.runIf(on)('names the count with a hash of the address, not the address itself', async () => {
    const db = new Firestore({ projectId: 'sruja-share-test' })
    const limiter = firestoreLimiter(db, () => Date.UTC(2026, 11, 12, 9, 30))
    const address = `203.0.113.9-${Date.now()}`
    await limiter.limit({ key: address })

    const kept = await db.collection('uploadCounts').get()
    const names = kept.docs.map((document) => document.id)
    expect(names.some((name) => name.includes(address))).toBe(false)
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
