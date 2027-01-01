export type ReviewLink = { kind: 'temporary' | 'draft'; id: string }

/**
 * The draft a page address names, 'damaged' when a review link was cut short or altered, or null for any other request.
 * Assistants repeat these links in prose, so punctuation after the 43-character ID is ignored.
 */
export function reviewLinkIn(request: string): ReviewLink | 'damaged' | null {
  const [, kind, rest = ''] = /^(temporary|draft)=(.*)$/s.exec(request) ?? []
  if (kind !== 'temporary' && kind !== 'draft') return null
  const id = /^[\w-]{43}/.exec(rest)?.[0]
  if (!id) return 'damaged'
  try {
    // Browsers percent-encode quotes, backticks and non-ASCII punctuation in an address.
    return /^[\p{P}\p{S}\s]*$/u.test(decodeURIComponent(rest.slice(id.length))) ? { kind, id } : 'damaged'
  } catch {
    return 'damaged'
  }
}
