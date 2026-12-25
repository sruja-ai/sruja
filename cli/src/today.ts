/** Returns the calendar date of this computer, such as 2026-12-24. Evidence and decisions go by it, and only this reads the clock for them. */
export function calendarToday(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}
