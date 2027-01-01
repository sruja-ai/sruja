// Checks for the markup that pictures are made of, for tests to hold them to. Tests call these;
// nothing that runs in the app does.

/** A tag that is well formed: a name, then attributes that are each a name and a value in double quotes. */
const WELL_FORMED_TAG = /^<(?:[a-z][\w:-]*(?:\s+[\w:-]+="[^"]*")*\s*\/?|\/[a-z][\w:-]*\s*|!--[\s\S]*--|\?[\s\S]*\?)>$/i

/**
 * The tags of a markup that are not well formed. A picture that is not well formed does not open in a viewer, and
 * looking for words in it, as the other tests do, would not notice.
 */
export function illFormedTags(markup: string): string[] {
  const bad: string[] = []
  for (let at = markup.indexOf('<'); at !== -1; at = markup.indexOf('<', at + 1)) {
    // A tag ends at the first > that is outside quotes.
    let quoted = false
    let end = at
    for (; end < markup.length; end++) {
      if (markup[end] === '"') quoted = !quoted
      if (markup[end] === '>' && !quoted) break
    }
    const tag = markup.slice(at, end + 1)
    if (!WELL_FORMED_TAG.test(tag)) bad.push(tag.slice(0, 60))
    at = end
  }
  return bad
}
