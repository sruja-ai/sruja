import type { Stop } from '../io/storage.ts'

/*
 * The browser's Back and Forward as a way through diagrams (spec 19, N.2b). Every move to another
 * diagram adds an entry whose state holds the diagram, the trail and the block to land on. The
 * address does not change for these moves, so a reload behaves as it always has.
 */

export type NavEntry = {
  /** The diagram to show. */
  id: string
  /** The diagrams above it, outermost first. */
  trail: Stop[]
  /** The block to pick on arrival, such as the one that opened the next diagram. */
  pick?: string | null
}

/** Whether the move on screen was asked for by the browser, so it is not written to the history again. */
let placing = false

/** Marks the next move as one the browser chose. Cleared once that move has been shown. */
export function beginBrowserMove(): void {
  placing = true
}

/** The move on screen is one the browser chose: do not write it to the history again. */
export function isPlacing(): boolean {
  return placing
}

/**
 * Puts a diagram on the browser's history. A move the browser asked for is not written again.
 * `replace` stands the entry in the place of the one the page is on, so the first Back after a
 * reload is a real step and not a no-op.
 */
export function remember(entry: NavEntry, replace = false): void {
  if (placing) {
    placing = false
    return
  }
  try {
    const state = { id: entry.id, trail: entry.trail, pick: entry.pick ?? null }
    if (replace) history.replaceState(state, '')
    else history.pushState(state, '')
  } catch {
    // A browser that refuses history still works; only Back and Forward through diagrams are lost.
  }
}

/** Reads the entry the browser just chose. Nothing when the state is not one of these. */
export function entryOf(state: unknown): NavEntry | null {
  if (typeof state !== 'object' || state === null) return null
  const entry = state as Partial<NavEntry>
  if (typeof entry.id !== 'string' || entry.id === '' || !Array.isArray(entry.trail)) return null
  return { id: entry.id, trail: entry.trail as Stop[], pick: entry.pick ?? null }
}

/** Whether the diagram an entry names is still kept here. */
export function stillKept(entry: NavEntry, kept: (id: string) => boolean): boolean {
  return kept(entry.id)
}
