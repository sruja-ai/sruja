import { createHmac } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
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

  // A hundred asks at once all count themselves in the same document. One that kept losing to the others was never
  // counted, so it must not go through: before the refusal, a burst like this one was allowed whole. A hundred is
  // enough to contend, and few enough not to starve the other emulator tests that run beside this one: four hundred
  // timed one of them out in CI.
  it.runIf(on)('lets no more than twenty through when a hundred shares are asked for at once', async () => {
    const db = new Firestore({ projectId: 'sruja-share-test' })
    const limiter = firestoreLimiter(db, () => Date.UTC(2026, 11, 12, 9, 30), KEY)
    const key = `test-rush-${Date.now()}`
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const answers = await Promise.all(Array.from({ length: 100 }, () => limiter.limit({ key })))

      const allowed = answers.filter((answer) => answer.success).length
      expect(allowed).toBeLessThanOrEqual(LIMIT)
      // What is kept says the same as the answers: every request that went through was counted, and nothing else was.
      // How many got through is the emulator's doing, so it is not pinned; that the count matches is.
      const minute = Math.floor(Date.UTC(2026, 11, 12, 9, 30) / 60_000)
      const count = await db.collection('uploadCounts').doc(`${createHmac('sha256', KEY).update(key).digest('hex')}-${minute}`).get()
      expect(count.data()?.count ?? 0).toBe(allowed)
      // Every refusal was a count that lost to other writers. None was allowed through a fault.
      expect(log.mock.calls.filter(([message]) => message !== 'upload limiter contention, refusing the request')).toEqual([])
    } finally {
      log.mockRestore()
      await db.terminate()
    }
  }, 60_000)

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

  it.runIf(on)('leaves no count in Firestore for a key with a ceiling of its own', async () => {
    const db = new Firestore({ projectId: 'sruja-share-test' })
    const limiter = firestoreLimiter(db, () => Date.UTC(2026, 11, 30, 9, 30), KEY)
    const key = `test-read-budget-${Date.now()}`

    // Past twenty, which a count in Firestore would have refused, and with nothing written there.
    for (let at = 0; at < LIMIT + 1; at++) expect((await limiter.limit({ key, max: 5 * LIMIT })).success, `read ${at + 1}`).toBe(true)
    const kept = await db.collection('uploadCounts').get()
    expect(kept.docs.some((document) => document.id.startsWith(createHmac('sha256', KEY).update(key).digest('hex')))).toBe(false)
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
  it('logs the storage fault and blocks MCP without logging the request key', async () => {
    const db = {
      collection: () => ({ doc: () => ({}) }),
      runTransaction: async () => { throw new Error('storage unavailable') },
    } as unknown as Firestore
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      expect(await firestoreLimiter(db, Date.now, KEY).limit({ key: 'assistant:192.0.2.1' })).toEqual({ success: false })
      expect(await firestoreLimiter(db, Date.now, KEY).limit({ key: 'mcp:tools:192.0.2.1' })).toEqual({ success: false })
      expect(log.mock.calls).toEqual([['MCP limiter unavailable, blocking the request', 'storage unavailable']])
    } finally {
      log.mockRestore()
    }
  })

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

  // Firestore gives up on a write that kept losing to other writers: gRPC ABORTED (10), and the 409 the client lists
  // beside it. That share was never counted, so letting it through would let a burst outrun the limit.
  it.each([10, 409])('refuses a share whose count lost a contention race (code %i), so an uncounted request never goes through', async (code) => {
    const db = {
      collection: () => ({ doc: () => ({}) }),
      runTransaction: async () => {
        throw Object.assign(new Error('Too much contention on these documents. Please try again.'), { code })
      },
    } as unknown as Firestore
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      expect(await firestoreLimiter(db, Date.now, KEY).limit({ key: 'anything' })).toEqual({ success: false })
      expect(log.mock.calls).toEqual([['upload limiter contention, refusing the request', `${code} Too much contention on these documents. Please try again.`]])
    } finally {
      log.mockRestore()
    }
  })

  /** Firestore during an outage: the count cannot be read at all. */
  const outage = () => ({
    collection: () => ({ doc: () => ({}) }),
    runTransaction: async () => {
      throw Object.assign(new Error('The service is currently unavailable.'), { code: 14 })
    },
  }) as unknown as Firestore

  // Feedback, review, notice, plan and access requests have no Turnstile behind them: the count is an account's only bound
  // there, so when it cannot be read the request is refused rather than let through uncounted (#995).
  it.each(['feedback:', 'feedback-read:', 'review:', 'review-read:', 'reviews:', 'notices:', 'notices-read:', 'access:', 'plans:'])(
    'refuses an account request keyed "%s" through an outage, because nothing else bounds it',
    async (prefix) => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      try {
        expect(await firestoreLimiter(outage(), Date.now, KEY).limit({ key: `${prefix}alice` })).toEqual({ success: false })
        expect(log.mock.calls).toEqual([['upload limiter unavailable, refusing the account request', '14 The service is currently unavailable.']])
      } finally {
        log.mockRestore()
      }
    },
  )

  // A limiter outage must not stop sharing: a Google account is its own proof, a team publish has no Turnstile, and an
  // anonymous sealed put keeps Turnstile. A signed-in publisher is counted by account, an anonymous one by address.
  it('still lets a publish through an outage, signed in or not, so that a limiter outage does not stop sharing', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      for (const key of ['uid:alice', '203.0.113.9']) {
        expect((await firestoreLimiter(outage(), Date.now, KEY).limit({ key })).success, key).toBe(true)
      }
    } finally {
      log.mockRestore()
    }
  })

  // Left as they were, and the issue does not name them: linking a chat tool and the directory keep the way through
  // an outage. Refusing those too is a decision for the maintainer.
  it.each(['directory:', 'hook-test:', 'slack:', 'teams:'])('still lets a "%s" request through an outage, as before', async (prefix) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      expect((await firestoreLimiter(outage(), Date.now, KEY).limit({ key: `${prefix}alice` })).success).toBe(true)
    } finally {
      log.mockRestore()
    }
  })
})

/*
 * A key that names a ceiling (`max`) is counted in the memory of the instance, never in Firestore. These run on every
 * machine: nothing here needs the emulator, and the point is precisely that Firestore is not asked.
 */
describe('a key with a ceiling of its own, counted in memory', () => {
  const AT = Date.UTC(2026, 11, 30, 9, 30)
  const READ = { key: 'read:alice', max: 1500 }
  const WRITE = { key: 'uid:alice' }

  /** Firestore with nothing behind it: every call is recorded and throws, so a count that went there would be seen. */
  function unasked() {
    const calls: string[] = []
    const refuse = (what: string) => () => {
      calls.push(what)
      throw new Error('Firestore was asked for a key counted in memory')
    }
    const db = { collection: refuse('collection'), runTransaction: refuse('runTransaction') } as unknown as Firestore
    return { db, calls }
  }

  /** Firestore as a store that counts, for the keys still sent there: a transaction reads the document it is given and writes one more. */
  function countingStore() {
    const counts = new Map<string, number>()
    const documents: string[] = []
    let transactions = 0
    const db = {
      collection: () => ({ doc: (name: string) => { documents.push(name); return { name } } }),
      runTransaction: async (work: (transaction: unknown) => unknown) => {
        transactions++
        return work({
          get: async (document: { name: string }) => ({ data: () => (counts.has(document.name) ? { count: counts.get(document.name) } : undefined) }),
          set: (document: { name: string }, value: { count: number }) => { counts.set(document.name, value.count) },
        })
      },
    } as unknown as Firestore
    return { db, documents, transactions: () => transactions }
  }

  it('lets two hundred overlapping requests of one account through, all of them, and asks Firestore for none', async () => {
    const { db, calls } = unasked()
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const limiter = firestoreLimiter(db, () => AT, KEY)
      const answers = await Promise.all(Array.from({ length: 200 }, () => limiter.limit(READ)))
      // In Firestore these contended on one document, and a loser was refused with 429 as if over its budget.
      expect(answers.filter((answer) => answer.success)).toHaveLength(200)
      expect(calls).toEqual([])
      expect(log).not.toHaveBeenCalled()
    } finally {
      log.mockRestore()
    }
  })

  it('answers the 1500th request of a minute and refuses the 1501st', async () => {
    const limiter = firestoreLimiter(unasked().db, () => AT, KEY)
    for (let n = 1; n < 1500; n++) expect((await limiter.limit(READ)).success, `request ${n}`).toBe(true)
    expect((await limiter.limit(READ)).success).toBe(true)
    // A refusal is not a count, so the next is refused too.
    expect((await limiter.limit(READ)).success).toBe(false)
    expect((await limiter.limit(READ)).success).toBe(false)
  })

  it('drops the counts of a minute once the next one starts', async () => {
    let at = AT
    const limiter = firestoreLimiter(unasked().db, () => at, KEY)
    for (let n = 0; n < 1500; n++) await limiter.limit(READ)
    expect((await limiter.limit(READ)).success).toBe(false)
    at += 60_000
    // The new minute counts from nothing: the 1500 of the minute before are dropped, not carried over.
    for (let n = 1; n < 1500; n++) expect((await limiter.limit(READ)).success, `request ${n}`).toBe(true)
    expect((await limiter.limit(READ)).success).toBe(true)
    expect((await limiter.limit(READ)).success).toBe(false)
  })

  it('counts each account on its own', async () => {
    const limiter = firestoreLimiter(unasked().db, () => AT, KEY)
    const bob = { key: 'read:bob', max: 1500 }
    for (let n = 0; n < 1500; n++) await limiter.limit(READ)
    expect((await limiter.limit(READ)).success).toBe(false)
    expect((await limiter.limit(bob)).success).toBe(true)
  })

  it('still sends a key without a ceiling to Firestore, where it stops at twenty', async () => {
    const store = countingStore()
    const limiter = firestoreLimiter(store.db, () => AT, KEY)
    for (let n = 0; n < LIMIT; n++) expect((await limiter.limit(WRITE)).success, `write ${n + 1}`).toBe(true)
    expect((await limiter.limit(WRITE)).success).toBe(false)
    // Each was a transaction on the one document of that key and minute, and a read is none of them.
    expect(store.documents).toHaveLength(LIMIT + 1)
    expect(store.transactions()).toBe(LIMIT + 1)
    for (let n = 0; n < LIMIT + 1; n++) expect((await limiter.limit(READ)).success).toBe(true)
    expect(store.transactions()).toBe(LIMIT + 1)
  })
})
