import type { Model } from '../model/types.ts'

/** How many steps back and forward are kept. */
export const HISTORY_LIMIT = 100

/** Undo history: the models that came before, and the ones that were undone. */
export type History = { past: Model[]; future: Model[] }

export function emptyHistory(): History {
  return { past: [], future: [] }
}

/** Records the model that is about to be replaced. Anything that could be redone is forgotten. */
export function record(history: History, previous: Model): History {
  return { past: [...history.past, previous].slice(-HISTORY_LIMIT), future: [] }
}

/** The step back, or undefined when there is none. `current` becomes redoable. */
export function undo(history: History, current: Model): { model: Model; history: History } | undefined {
  const previous = history.past.at(-1)
  if (!previous) return undefined
  return { model: previous, history: { past: history.past.slice(0, -1), future: [current, ...history.future] } }
}

/** The step forward again, or undefined when there is none. `current` becomes undoable. */
export function redo(history: History, current: Model): { model: Model; history: History } | undefined {
  const [next, ...future] = history.future
  if (!next) return undefined
  return { model: next, history: { past: [...history.past, current], future } }
}
