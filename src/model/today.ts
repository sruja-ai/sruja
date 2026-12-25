/** Returns the day as this computer's own calendar has it, written YYYY-MM-DD, so it compares with a date read from a file. */
export function calendarToday(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}
