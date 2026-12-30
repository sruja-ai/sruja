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
 */

export const LIMIT = 20
const MINUTE = 60 * 1000
const COLLECTION = 'uploadCounts'

export type Limiter = { limit(options: { key: string }): Promise<{ success: boolean }> }

export function firestoreLimiter(db: Firestore, now: () => number = Date.now, hashKey?: string): Limiter {
  return {
    async limit({ key }) {
      try {
        const minute = Math.floor(now() / MINUTE)
        const document = db.collection(COLLECTION).doc(`${stamp(key, hashKey)}-${minute}`)
        return await db.runTransaction(async (transaction) => {
          const kept = await transaction.get(document)
          const count = Number(kept.data()?.count ?? 0)
          if (count >= LIMIT) return { success: false }
          transaction.set(document, {
            count: count + 1,
            // A Date is stored as a Timestamp, which is what the TTL policy counts from.
            expireAt: new Date(now() + 2 * MINUTE),
          })
          return { success: true }
        })
      } catch (error) {
        // MCP requires a working limiter. Existing share uploads retain their Turnstile fallback.
        if (key.startsWith('mcp:')) {
          console.error('MCP limiter unavailable, blocking the request', faultText(error))
          return { success: false }
        }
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
