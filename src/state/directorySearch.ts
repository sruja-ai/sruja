import { create } from 'zustand'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import type { SignedIn } from '../io/firebaseAuth.ts'
import type { Refusal } from '../io/share.ts'
import { searchWorkspaceDirectory } from '../io/workspaceDirectory.ts'
import type { DirectoryPage, DirectoryQuery } from '../io/workspaceDirectory.ts'

/*
 * The last search of the Workspace directory. It is kept while the page is open, so that closing the Library to look at
 * a result and opening it again shows the same results. It belongs to one sign-in and is cleared with it.
 */

export type DirectorySearchState = {
  query: DirectoryQuery
  /** The results so far, or null before the first answer. */
  found: DirectoryPage | null
  isSearching: boolean
  /** Why the last request gave nothing, or null. */
  refusal: Refusal | null
  /** The link of the result to put the focus on when the Library opens next, or null. */
  returnToId: string | null
  /** Searches from the first page. */
  search: (query: DirectoryQuery) => Promise<void>
  /** Adds the next page to the results. */
  searchNextPage: () => Promise<void>
  /** Clears results that belong to another sign-in than the one given. */
  keepFor: (who: SignedIn | null) => void
  returnTo: (id: string | null) => void
}

const EMPTY = { query: { words: '', team: '' }, found: null, isSearching: false, refusal: null, returnToId: null }

/** The sign-in the results belong to: the account and its Workspace. */
let owner: string | null = null
/** Goes up with every request and every change of sign-in, so that a late answer is dropped. */
let latest = 0

export const useDirectorySearch = create<DirectorySearchState>((set, get) => {
  const ask = async (query: DirectoryQuery, cursor: string | null): Promise<DirectoryPage | null> => {
    const at = ++latest
    set({ query, isSearching: true, refusal: null })
    const token = await firebaseAuth().idToken()
    const answer = token ? await searchWorkspaceDirectory(query, cursor, token) : ({ ok: false, reason: 'word' } as const)
    if (at !== latest) return null
    set({ isSearching: false, refusal: answer.ok ? null : answer.reason })
    return answer.ok ? answer.value : null
  }

  return {
    ...EMPTY,
    search: async (query) => {
      const page = await ask(query, null)
      if (page) set({ found: page })
    },
    searchNextPage: async () => {
      const { query, found } = get()
      if (found?.cursor === undefined) return
      const page = await ask(query, found.cursor)
      if (!page) return
      // A system published between two pages can move into the second one.
      const known = new Set(found.systems.map((system) => system.id))
      set({ found: { ...page, systems: [...found.systems, ...page.systems.filter((system) => !known.has(system.id))] } })
    },
    keepFor: (who) => {
      const next = who === null ? null : `${who.uid} ${who.hd}`
      if (next === owner) return
      owner = next
      latest++
      set(EMPTY)
    },
    returnTo: (returnToId) => set({ returnToId }),
  }
})
