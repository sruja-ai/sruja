import type { StateCreator } from 'zustand'
import type { UiState } from './ui.ts'

/*
 * The visit: what this browser remembers while the page is open — the tour it was offered, the
 * diagrams it has seen, the map rows it folds, the block types it has used and the challenges it
 * has cleared. Nothing here outlives the page.
 */

/** How many blocks are remembered as used lately. */
const RECENT_LIMIT = 6

export type SessionSlice = {
  /** The tour offered to a newcomer, if one is on. */
  tour: {
    steps: { id: string; name: string; caption: string }[]
    at: number
    started: boolean
    scenario?: { diagramId: string; flowId: string; name: string }
  } | null
  /** Whether the tour has already been offered here. */
  tourOffered: boolean
  /** Diagrams of a system opened in this browser, so the map can mark those not yet seen. */
  seenDiagrams: string[]
  /** Which diagram ids each system's map holds folded away, kept from one visit to the next. */
  mapFolded: Record<string, string[]>
  /** Block types used lately, most recent first. */
  recent: string[]
  /** The ids of the challenges that were cleared, in the order they were. */
  cleared: string[]

  /** Marks a diagram as having been opened here. */
  markSeen: (id: string) => void
  /** Remembers which rows of one system's map are folded away, so they are folded next visit too. */
  setMapFolded: (systemId: string, ids: readonly string[]) => void
  /** Notes that a block type was used, so it is offered first next time. */
  noteUsed: (type: string) => void
  /** Marks a challenge as cleared. Says whether it was not already marked. */
  markCleared: (id: string) => boolean
}

export const createSessionSlice: StateCreator<UiState, [], [], SessionSlice> = (set, get) => ({
  tour: null,
  tourOffered: false,
  seenDiagrams: [],
  mapFolded: {},
  recent: [],
  cleared: [],

  markSeen: (id) => set((state) => (state.seenDiagrams.includes(id) ? state : { seenDiagrams: [...state.seenDiagrams, id] })),
  // A system with nothing folded away is not named in what is kept at all, so only what folds is held.
  setMapFolded: (systemId, ids) =>
    set((state) => {
      const mapFolded = { ...state.mapFolded }
      if (ids.length === 0) delete mapFolded[systemId]
      else mapFolded[systemId] = [...ids]
      return { mapFolded }
    }),
  noteUsed: (type) => set((state) => ({ recent: [type, ...state.recent.filter((used) => used !== type)].slice(0, RECENT_LIMIT) })),
  markCleared: (id) => {
    if (get().cleared.includes(id)) return false
    set((state) => ({ cleared: [...state.cleared, id] }))
    return true
  },
})
