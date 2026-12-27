import { create } from 'zustand'
import type { MyShare } from '../io/share.ts'

/*
 * When the links a person made end, as My links last read it from the share service. Kept while the page is open, so
 * that the list of what needs attention can use the dates without a request of its own.
 */

export type OwnLinksState = {
  /** The sign-in the dates belong to, from `ownerOf`, or null before they were read. */
  owner: string | null
  /** The end date of each link, by the link's id. */
  ends: Readonly<Record<string, string>>
  /** Replaces the dates with the links just read, or clears them when they could not be read. */
  keepOwnLinks: (owner: string | null, links: readonly MyShare[] | null) => void
  /** Records the new end date of a link that was published again. Does nothing for a link that is not the person's own. */
  setLinkEnd: (id: string, expiresAt: string) => void
}

export const useOwnLinks = create<OwnLinksState>((set) => ({
  owner: null,
  ends: {},
  keepOwnLinks: (owner, links) =>
    set(owner === null || links === null ? { owner: null, ends: {} } : { owner, ends: Object.fromEntries(links.map(({ id, expiresAt }) => [id, expiresAt])) }),
  setLinkEnd: (id, expiresAt) => set(({ ends }) => (Object.hasOwn(ends, id) ? { ends: { ...ends, [id]: expiresAt } } : {})),
}))
