import type { Audience, LinkAccess } from './linkAccess.ts'

/** How one person stands on a team link, as the owner's own access info says. */
export type AccessReview = {
  audience: Audience
  reader: 'bound' | 'unbound' | null
  publisher: 'accepted' | 'invited' | null
  offered: boolean
}

const emailOf = (address: string): string => address.trim().toLowerCase()

/**
 * The owner's view of one person on a team link — the audience, how they read, how they publish and
 * whether ownership is offered to them — or null when the access is not the owner's own, the owned
 * info is missing or the query is blank. Counts every address matching the trimmed, case-insensitive
 * query; only what the lists name counts, and no identity, history or revision leaves with it.
 */
export function accessReview(access: LinkAccess | null, email: string): AccessReview | null {
  const query = emailOf(email)
  if (!access || access.part !== 'owner' || !access.owned || query === '') return null
  const { owned } = access
  // Every match counts: a duplicate with a different state must not hide the other.
  const readers = owned.readers.filter(reader => emailOf(reader.email) === query)
  const publishers = owned.publishers.filter(publisher => emailOf(publisher.email) === query)
  return {
    audience: owned.audience,
    reader: readers.some(reader => reader.bound) ? 'bound' : readers.length ? 'unbound' : null,
    publisher: publishers.some(publisher => publisher.accepted) ? 'accepted' : publishers.length ? 'invited' : null,
    offered: owned.offeredTo !== undefined && emailOf(owned.offeredTo) === query,
  }
}
