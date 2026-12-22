/** Returns when a comment was written as a short local date and time, "13 Dec, 10:15", or the text unchanged when it is not a date. */
export function commentDate(at: string): string {
  const written = new Date(at)
  if (Number.isNaN(written.getTime())) return at
  return written.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}
