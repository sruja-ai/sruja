const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})(?:T([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):?[0-5]\d)?)?$/
const OFFSET_WITHOUT_COLON = /([+-]\d{2})(\d{2})$/

/** Parses an ISO date or timestamp strictly, returning epoch ms or null for malformed values. */
export function parseIsoDate(at: string | null | undefined): number | null {
  if (!at) return null
  const match = ISO_DATE.exec(at)
  if (!match) return null
  const [year, month, day] = match.slice(1, 4).map(Number) as [number, number, number]
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth) return null
  const parsed = Date.parse(at.replace(OFFSET_WITHOUT_COLON, '$1:$2'))
  return Number.isNaN(parsed) ? null : parsed
}
