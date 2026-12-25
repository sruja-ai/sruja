import { diagramsKept, useDiagrams } from '../state/diagrams.ts'

/**
 * Tracks one open diagram-rename input so Escape restores the name the input opened with after a
 * tab switch has saved intermediate text, unless another tab has renamed or removed the diagram since.
 */
export type RenameDraft = {
  /** The diagram's name when the input opened. */
  openedName: string
  /** The last trimmed text this input accepted, so repeated blurs with a taken name do not re-save. */
  lastSavedText: string
  /** The actual stored name written by this input, or null when it has not saved a change yet. */
  savedName: string | null
  /** True when the save succeeded only in memory (for example the open diagram while storage is full). */
  inMemoryOnly: boolean
}

/** Creates tracking state for a rename input that opened with `openedName`. */
export const createRenameDraft = (openedName: string): RenameDraft => ({
  openedName,
  lastSavedText: openedName,
  savedName: null,
  inMemoryOnly: false,
})

const storedDiagramName = (id: string): string | undefined =>
  diagramsKept().find((diagram) => diagram.id === id)?.name

/**
 * Saves `rawValue` when it is non-empty and differs from the last text this input accepted.
 * Calls `save` with the trimmed name (or `null` when nothing new should be written to the diagram),
 * records the actual stored name on success, and returns whether the save succeeded.
 */
export function commitRenameDraft(
  draft: RenameDraft,
  id: string,
  rowName: string,
  rawValue: string,
  save: (name: string | null) => boolean,
): boolean {
  const text = rawValue.trim()
  if (text === '' || text === draft.lastSavedText) return save(null)
  const name = text !== rowName ? text : null
  const storedBefore = storedDiagramName(id)
  const ok = save(name)
  if (!ok) return false
  draft.lastSavedText = text
  if (name === null) return true
  const storedAfter = storedDiagramName(id)
  if (storedAfter !== undefined && storedAfter !== storedBefore) {
    draft.savedName = storedAfter
    draft.inMemoryOnly = false
  } else {
    const state = useDiagrams.getState()
    const memoryName = state.id === id ? state.name : undefined
    draft.savedName = memoryName !== undefined && memoryName !== draft.openedName ? memoryName : null
    draft.inMemoryOnly = draft.savedName !== null
  }
  return true
}

/**
 * Returns the opening name to restore on Escape, or `null` when this input has not saved a change
 * or another tab has renamed or removed the diagram since the save.
 */
export function restoreNameOnEscape(draft: RenameDraft, id: string): string | null {
  if (draft.savedName === null || draft.savedName === draft.openedName) return null
  const stored = storedDiagramName(id)
  if (draft.inMemoryOnly) {
    const state = useDiagrams.getState()
    return stored === draft.openedName && state.id === id && state.name === draft.savedName ? draft.openedName : null
  }
  return stored === draft.savedName ? draft.openedName : null
}
