import { isRecord } from '../model/guards.ts'
import type { Model } from '../model/types.ts'
import { emptyHistory } from './history.ts'
import { readStorage } from '../io/storage.ts'
import type { History } from './history.ts'

/*
 * The steps back, kept from one page load to the next for the diagram that is open again. They
 * live with the tab rather than with the browser, as the diagrams do not: another tab has its own,
 * and closing this one forgets them. The diagram itself is saved whatever happens; these are only
 * so that an edit made just before a reload can still be taken back.
 */

/** How many steps are kept. Fewer than the undo history holds, so a long session never fills the tab's storage. */
export const KEPT_STEPS = 40
/** How much text they may take up, in characters. When there is more, the oldest steps are left out. */
const KEPT_ROOM = 2_000_000

export const UNDO_KEY = 'sruja:undo'

/** The part of the browser's storage that is used. */
export type UndoStorage = Pick<globalThis.Storage, 'getItem' | 'setItem'>

/**
 * The storage of the tab: the browser's own, a stand-in given by a test, or none at all when a test
 * gives none. Outside a browser there is none, and in one that blocks what sites keep it throws to
 * be read, which reads the same.
 */
let given: UndoStorage | null | undefined
export function useUndoStorage(where: UndoStorage | null): void {
  given = where
}
const storage = (): UndoStorage | null => (given === undefined ? readStorage(() => sessionStorage) : given)

/** Keeps the steps back for a diagram. When it has none, what was kept for another diagram goes. */
export function keepUndo(diagramId: string, history: History): void {
  const where = storage()
  if (!where) return

  let steps = history.past.slice(-KEPT_STEPS)
  try {
    for (;;) {
      const text = JSON.stringify(steps.length === 0 ? null : { diagramId, past: steps })
      if (text.length <= KEPT_ROOM || steps.length === 0) {
        where.setItem(UNDO_KEY, text)
        return
      }
      steps = steps.slice(1)
    }
  } catch {
    // Storage that is full, or closed to the page, is no reason to stop: the steps are a convenience.
  }
}

/** The steps kept for a diagram. None when none were kept, when they were kept for another diagram, or when they no longer read back as diagrams. */
export function keptUndo(diagramId: string): History {
  const where = storage()
  if (!where) return emptyHistory()

  try {
    const parsed: unknown = JSON.parse(where.getItem(UNDO_KEY) ?? 'null')
    if (!isRecord(parsed) || parsed.diagramId !== diagramId || !Array.isArray(parsed.past) || !parsed.past.every(isDiagram)) return emptyHistory()
    return { past: parsed.past as Model[], future: [] }
  } catch {
    return emptyHistory()
  }
}

const isDiagram = (value: unknown): boolean => isRecord(value) && Array.isArray(value.nodes) && Array.isArray(value.edges)
