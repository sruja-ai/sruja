/**
 * A requirement sentence copied from a document kept elsewhere (spike for #1551): pinned to blocks by
 * id, with the source address and the revision the copy was taken at. The external document stays
 * authoritative; this is a labeled copy, never a sync.
 */
export type RequirementExcerpt = {
  id: string
  /** The requirement as the source has it, in a sentence or two. */
  text: string
  /** The block ids this requirement speaks about. A name that matches no block here is kept but shown nowhere. */
  targets: string[]
  /** Where it was copied from, kept as it was pasted and never fetched. */
  sourceUrl?: string
  /** A few words naming the source, shown instead of the bare address. */
  sourceLabel?: string
  /** The revision or date of the source this copy was taken at, so a changed source can be seen. */
  copiedAt?: string
}
