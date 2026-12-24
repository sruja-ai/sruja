import { parseIsoDate } from '../model/isoDate.ts'

/*
 * The order of records by the `at` of each, which is a calendar date or a time with its zone. A date does not say where it was
 * that date, so it stands for every moment that is, from UTC+14 to UTC-12. Two dates are compared as dates.
 */

type Written = { at: string }

const HOUR = 60 * 60 * 1000
const isTime = (at: string): boolean => at.includes('T')
const earliest = (at: string): number => parseIsoDate(at)! - (isTime(at) ? 0 : 14 * HOUR)
const latest = (at: string): number => parseIsoDate(at)! + (isTime(at) ? 0 : 36 * HOUR - 1)

/** Whether one was written before the other wherever each was written. False when it cannot be known. */
export function isSurelyBefore(one: Written, other: Written): boolean {
  if (!isTime(one.at) && !isTime(other.at)) return one.at < other.at
  return latest(one.at) < earliest(other.at)
}

/** Returns the latest: the last in the list of those that none was surely written after. Undefined for an empty list. */
export function latestWritten<R extends Written>(records: readonly R[]): R | undefined {
  // Both ends are worked out once, since a file can hold a great many records about one check.
  const lastStart = records.reduce((last, { at }) => Math.max(last, earliest(at)), -Infinity)
  const lastDate = records.reduce((last, { at }) => (!isTime(at) && at > last ? at : last), '')
  return records.findLast(({ at }) => latest(at) >= lastStart && (isTime(at) || at === lastDate))
}
