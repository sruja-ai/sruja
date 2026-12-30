/*
 * A count of requests per key for the minute that is running, kept in the memory of this service instance. It is for a
 * caller that names its own ceiling and asks far more often than it writes: the account's team reads (#1002).
 *
 * Counted in Firestore, every read would be a write transaction on one document per account and minute. Two requests
 * of one account that overlap (a portfolio scan and a page asking its link's head, access, live status and watching
 * list) contend on that document, and the one that loses is refused as if it were over its budget, far below the
 * ceiling. It also bills a write for every read the budget is meant to make cheaper. Here a count is a map lookup:
 * nothing contends, nothing is billed, and Firestore being down does not reach it.
 *
 * The count is of this instance alone. The service is capped at five instances (`.github/workflows/deploy-share.yml`),
 * so one account is allowed at most five times its ceiling a minute over all of them, which still bounds the cost.
 * Nothing is kept past the minute it was counted in: a request in a new minute drops the counts of the one before, so
 * the memory holds one minute of keys at most, and nothing but a key and its count is ever kept or logged.
 */

const MINUTE = 60 * 1000

export type MinuteWindow = { limit(options: { key: string; max: number }): boolean }

/** The counts of one minute. */
type Counts = { minute: number; byKey: Map<string, number> }

export function minuteWindow(now: () => number = Date.now): MinuteWindow {
  let current: Counts | null = null
  return {
    limit({ key, max }) {
      const minute = Math.floor(now() / MINUTE)
      if (current === null || current.minute !== minute) current = { minute, byKey: new Map() }
      const count = current.byKey.get(key) ?? 0
      if (count >= max) return false
      current.byKey.set(key, count + 1)
      return true
    },
  }
}
