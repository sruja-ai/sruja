/**
 * The kinds said so far, with the one at `at` said. The list grows to reach the line, for a person
 * who answers the last line first: mapping over what was there could not fill what was not.
 */
export function withKindAt(overrides: readonly string[], at: number, kind: string): string[] {
  const next = overrides.slice()
  while (next.length <= at) next.push('')
  next[at] = kind
  return next
}
