import { createHmac, createHash } from 'node:crypto'
import type { Firestore } from '@google-cloud/firestore'
import { faultText } from './http.ts'
import { minuteWindow } from './minuteWindow.ts'

/*
 * Twenty shares a minute from one address. The address is hashed before it is named, so no raw IP is kept. Each minute
 * gets one document, which counts itself up and then goes away on its own two minutes later, through the TTL policy
 * on `expireAt`. The TTL field must be a Timestamp; a string is ignored and the document would stay forever.
 *
 * A plain hash of an IPv4 address can be tried out at four billion guesses, so this is an HMAC with a key that never
 * leaves the service. If Firestore cannot be asked, the share is allowed: Turnstile still guards writes, and a limiter
 * outage must not stop sharing. A count that lost to other writers is refused instead: that share was never counted.
 * So is a request that is an account's only bound (see `ACCOUNT_ONLY_KEYS`): nothing else would stop it.
 *
 * A caller with its own key may name a ceiling for it (`max`), the way the team read routes do. Such a key is counted
 * in the memory of this instance (`minuteWindow.ts`) and Firestore is never asked for it; a key without a ceiling is
 * counted in Firestore and stops at `LIMIT`.
 */

export const LIMIT = 20
const MINUTE = 60 * 1000
const COLLECTION = 'uploadCounts'

/**
 * The keys that are an account's only bound. Feedback, review, notice, plan and access requests have no Turnstile behind
 * them, so when the count cannot be read they are refused rather than let through uncounted. MCP and assistant
 * calls also require a working limiter.
 */
const ACCOUNT_ONLY_KEYS = ['feedback:', 'feedback-read:', 'review:', 'review-read:', 'reviews:', 'notices:', 'notices-read:', 'access:', 'plans:', 'showcase-report:', 'showcase-open:', 'showcase-publish:']

export type Limiter = { limit(options: { key: string; max?: number }): Promise<{ success: boolean }> }

export function firestoreLimiter(db: Firestore, now: () => number = Date.now, hashKey?: string): Limiter {
  const window = minuteWindow(now)
  return {
    async limit({ key, max }) {
      // Before the try: a key counted in memory is never a Firestore call, so no fault there can refuse or allow it.
      if (max !== undefined) return { success: window.limit({ key, max }) }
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
        // Assistant and MCP require a working limiter. Existing share uploads retain their Turnstile fallback.
        if (key.startsWith('assistant:')) return { success: false }
        if (key.startsWith('mcp:')) {
          console.error('MCP limiter unavailable, blocking the request', faultText(error))
          return { success: false }
        }
        // A count that kept losing to other writers was never taken, and a burst that outruns the limit would ride on it.
        if (isFirestoreContention(error)) {
          console.error('upload limiter contention, refusing the request', faultText(error))
          return { success: false }
        }
        if (ACCOUNT_ONLY_KEYS.some((prefix) => key.startsWith(prefix))) {
          console.error('upload limiter unavailable, refusing the account request', faultText(error))
          return { success: false }
        }
        console.error('upload limiter unavailable, allowing the share', faultText(error))
        return { success: true }
      }
    },
  }
}

/**
 * Whether Firestore gave up on the count because other writers kept winning: gRPC ABORTED (10). The client lists 409
 * beside it as the same condition, so both are named. The client retries both before it gives up, so this is
 * contention that outlasted the retries — not an outage, which still lets sharing through.
 */
function isFirestoreContention(error: unknown): boolean {
  const code = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined
  return code === 10 || code === 409
}

/** A name that cannot be turned back into the address. With a key it is an HMAC; without one, a plain hash (local use only). */
function stamp(key: string, hashKey?: string): string {
  return hashKey
    ? createHmac('sha256', hashKey).update(key).digest('hex')
    : createHash('sha256').update(key).digest('hex')
}
