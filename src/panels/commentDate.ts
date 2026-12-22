const TIMESTAMP = /^(\d{4})-(\d{2})-(\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):?[0-5]\d)?$/
const OFFSET_WITHOUT_COLON = /([+-]\d{2})(\d{2})$/

/**
 * Returns when a comment was written as a short local date and time, "13 Dec, 10:15", or null when `at` is not an ISO timestamp.
 * An imported file may hold any text here, and Date alone reads "0" as the year 2000 and 30 February as 2 March.
 */
export function commentDate(at: string): string | null {
  const parts = TIMESTAMP.exec(at)
  if (parts === null) return null
  const [year, month, day] = parts.slice(1, 4).map(Number) as [number, number, number]
  // Day 0 of the next month is the last day of this one.
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth) return null
  // +0530 is a valid offset, but engines are only required to read +05:30.
  return new Date(at.replace(OFFSET_WITHOUT_COLON, '$1:$2')).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}
