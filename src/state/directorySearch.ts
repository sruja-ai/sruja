import { create } from 'zustand'
import type { SignedIn } from '../io/firebaseAuth.ts'
import type { Refusal } from '../io/share.ts'
import { withToken } from '../io/withToken.ts'
import { searchWorkspaceDirectory } from '../io/workspaceDirectory.ts'
import type { DirectoryPage, DirectoryQuery } from '../io/workspaceDirectory.ts'

/*
 * The last search of the Workspace directory. It is kept while the page is open, so that closing the Library to look at
 * a result and opening it again shows the same results. It belongs to one sign-in and is cleared with it.
 */

export type DirectorySearchState = {
  /** The sign-in the search belongs to, from `ownerOf`, or null when nobody is signed in. */
  owner: string | null
  query: DirectoryQuery
  /** The results so far, or null before the first answer. */
  found: DirectoryPage | null
  /** The query `found` answers. It is not `query` while another search runs, or after that one was refused. */
  foundFor: DirectoryQuery | null
  isSearching: boolean
  /** Why the last request gave nothing, or null. */
  refusal: Refusal | null
  /** The link of the result to put the focus on when the Library opens next, or null. */
  returnToId: string | null
  /** Searches from the first page. */
  search: (query: DirectoryQuery) => Promise<void>
  /** Reads the results on show again, as many of them as there are. */
  refresh: () => Promise<void>
  /** Adds the next page to the results. Does nothing while they answer another query than the last one asked. */
  searchNextPage: () => Promise<void>
  /** Clears a search that belongs to another sign-in than the one given. */
  keepFor: (who: SignedIn | null) => void
  returnTo: (id: string | null) => void
}

const EMPTY = { query: { words: '', team: '' }, found: null, foundFor: null, isSearching: false, refusal: null, returnToId: null }

/** Names a sign-in by its account and its Workspace. */
export const ownerOf = (who: SignedIn | null): string | null => (who === null ? null : `${who.uid} ${who.hd}`)

/** Goes up with every request and every change of sign-in, so that a late answer is dropped. */
let latest = 0

/** Adds a page to the results. A system published between two pages can be in both. */
function withPage(found: DirectoryPage | null, page: DirectoryPage): DirectoryPage {
  if (found === null) return page
  const known = new Set(found.systems.map((system) => system.id))
  return { ...page, systems: [...found.systems, ...page.systems.filter((system) => !known.has(system.id))] }
}

export const useDirectorySearch = create<DirectorySearchState>((set, get) => {
  /** Reads pages after `from` until there are `count` systems or no more pages, and shows them all at once. */
  const read = async (query: DirectoryQuery, from: DirectoryPage | null, count: number): Promise<void> => {
    const at = ++latest
    set({ query, isSearching: true, refusal: null })
    let found = from
    do {
      const cursor = found?.cursor ?? null
      const answer = (await withToken((token) => searchWorkspaceDirectory(query, cursor, token))) ?? ({ ok: false, reason: 'word' } as const)
      if (at !== latest) return
      if (!answer.ok) {
        set({ isSearching: false, refusal: answer.reason })
        return
      }
      found = withPage(found, answer.value)
    } while (found.systems.length < count && found.cursor !== undefined)
    set({ isSearching: false, found, foundFor: query })
  }

  return {
    owner: null,
    ...EMPTY,
    search: (query) => read(query, null, 0),
    refresh: async () => {
      const { query, found, foundFor } = get()
      await read(query, null, foundFor === query ? (found?.systems.length ?? 0) : 0)
    },
    searchNextPage: async () => {
      const { query, found, foundFor } = get()
      if (found?.cursor === undefined || foundFor !== query) return
      await read(query, found, found.systems.length + 1)
    },
    keepFor: (who) => {
      const owner = ownerOf(who)
      if (owner === get().owner) return
      latest++
      set({ owner, ...EMPTY })
    },
    returnTo: (returnToId) => set({ returnToId }),
  }
})
