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

/** Whether two values of one shape hold the same thing: by identity, then by what JSON.stringify sees, key order included. Used for two diagrams, and for two projections of a diagram. */
export function sameDiagram<T>(a: T, b: T): boolean {
  // The same object holds the same diagram: the gesture that never moved — the common one, a click
  // on the canvas — is settled without serializing. Anything else is serialized whole, and that is
  // the right trade: what "unchanged" means here is what JSON.stringify sees, key order included,
  // and models that come back from a file carry the file's own key order, so a cheaper structural
  // walk could say "unchanged" where this honestly records a step. On a thousand-block diagram a
  // comparison is half a millisecond when the models differ, up to about a millisecond and a half
  // when the content is equal, paid once per edit, not per frame.
  if (a === b) return true
  return JSON.stringify(a) === JSON.stringify(b)
}
