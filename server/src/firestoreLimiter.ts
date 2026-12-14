import { createHash } from 'node:crypto'
import type { Firestore } from '@google-cloud/firestore'

/*
 * Twenty shares a minute from one address. The address is hashed before it is named, so no raw IP is kept. Each minute
 * gets one document, which counts itself up and then goes away on its own two minutes later, through the TTL policy
 * on `expireAt`.
 *
 * If Firestore cannot be asked, the share is allowed. Turnstile still guards writes, and a limiter outage must not stop
 * sharing.
 */

export const LIMIT = 20
const MINUTE = 60 * 1000
const COLLECTION = 'uploadCounts'

export type Limiter = { limit(options: { key: string }): Promise<{ success: boolean }> }

export function firestoreLimiter(db: Firestore, now: () => number = Date.now): Limiter {
  return {
    async limit({ key }) {
      try {
        const minute = Math.floor(now() / MINUTE)
        const document = db.collection(COLLECTION).doc(`${sha256(key)}-${minute}`)
        return await db.runTransaction(async (transaction) => {
          const kept = await transaction.get(document)
          const count = Number(kept.data()?.count ?? 0)
          if (count >= LIMIT) return { success: false }
          transaction.set(document, { count: count + 1, expireAt: new Date(now() + 2 * MINUTE).toISOString() })
          return { success: true }
        })
      } catch (error) {
        // The limiter is a brake, not the lock on the door. Sharing continues without it.
        console.error('upload limiter unavailable, allowing the share', error)
        return { success: true }
      }
    },
  }
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}
