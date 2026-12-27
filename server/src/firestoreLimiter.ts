import { createHmac, createHash } from 'node:crypto'
import type { Firestore } from '@google-cloud/firestore'
import { faultText } from './http.ts'

/*
 * Twenty shares a minute from one address. The address is hashed before it is named, so no raw IP is kept. Each minute
 * gets one document, which counts itself up and then goes away on its own two minutes later, through the TTL policy
 * on `expireAt`. The TTL field must be a Timestamp; a string is ignored and the document would stay forever.
 *
 * A plain hash of an IPv4 address can be tried out at four billion guesses, so this is an HMAC with a key that never
 * leaves the service. If Firestore cannot be asked, the share is allowed: Turnstile still guards writes, and a limiter
 * outage must not stop sharing.
 *
 * A caller with its own key may name a higher ceiling for it (`max`), the way the team read routes do; a key without
 * one stops at `LIMIT`.
 */

export const LIMIT = 20
const MINUTE = 60 * 1000
const COLLECTION = 'uploadCounts'

export type Limiter = { limit(options: { key: string; max?: number }): Promise<{ success: boolean }> }

export function firestoreLimiter(db: Firestore, now: () => number = Date.now, hashKey?: string): Limiter {
  return {
    async limit({ key, max }) {
      try {
        const ceiling = max ?? LIMIT
        const minute = Math.floor(now() / MINUTE)
        const document = db.collection(COLLECTION).doc(`${stamp(key, hashKey)}-${minute}`)
        return await db.runTransaction(async (transaction) => {
          const kept = await transaction.get(document)
          const count = Number(kept.data()?.count ?? 0)
          if (count >= ceiling) return { success: false }
          transaction.set(document, {
            count: count + 1,
            // A Date is stored as a Timestamp, which is what the TTL policy counts from.
            expireAt: new Date(now() + 2 * MINUTE),
          })
          return { success: true }
        })
      } catch (error) {
        // The limiter is a brake, not the lock on the door. Sharing continues without it.
        console.error('upload limiter unavailable, allowing the share', faultText(error))
        return { success: true }
      }
    },
  }
}

/** A name that cannot be turned back into the address. With a key it is an HMAC; without one, a plain hash (local use only). */
function stamp(key: string, hashKey?: string): string {
  return hashKey
    ? createHmac('sha256', hashKey).update(key).digest('hex')
    : createHash('sha256').update(key).digest('hex')
}
