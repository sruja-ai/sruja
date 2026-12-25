import { keptSave, useDiagrams } from '../state/diagrams.ts'

type SavedName = { previous: string; saved: string }

/**
 * Tracks one open diagram-rename input so Escape restores what the input overwrote after a tab
 * switch saved intermediate text, unless another tab changed the diagram or system since.
 */
export type RenameDraft = {
  /** The last trimmed text this input accepted, so repeated blurs with a taken name do not re-save. */
  lastSavedText: string
  /** The diagram name this input overwrote and the actual name stored, or null when not yet saved. */
  diagram: SavedName | null
  /** The system renamed as a side effect of renaming an untitled system's root diagram. */
  system: (SavedName & { id: string }) | null
  /** True when the last diagram save succeeded only in memory (open diagram while storage is full). */
  inMemoryOnly: boolean
}

/** Creates tracking state for a rename input that opened with `openedName`. */
export const createRenameDraft = (openedName: string): RenameDraft => ({
  lastSavedText: openedName,
  diagram: null,
  system: null,
  inMemoryOnly: false,
})

/**
 * Saves `rawValue` when it is non-empty and differs from the last text this input accepted.
 * Calls `save` with the trimmed name (or `null` when nothing new should be written to the diagram),
 * records what this input overwrote and stored on success, and returns whether the save succeeded.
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
  const savedBefore = keptSave()
  const diagramBefore = savedBefore.diagrams.find((entry) => entry.id === id)
  const systemBefore = diagramBefore ? savedBefore.systems[diagramBefore.systemId] : undefined
  const ok = save(name)
  if (!ok) return false
  draft.lastSavedText = text
  if (name === null) return true
  const savedAfter = keptSave()
  const diagramAfter = savedAfter.diagrams.find((entry) => entry.id === id)
  if (diagramBefore !== undefined && diagramAfter !== undefined && diagramAfter.name !== diagramBefore.name) {
    // If another tab renamed the diagram between saves, keep that name as what Escape restores.
    const previous = draft.diagram !== null && diagramBefore.name === draft.diagram.saved ? draft.diagram.previous : diagramBefore.name
    draft.diagram = { previous, saved: diagramAfter.name }
    draft.inMemoryOnly = false
  } else {
    const state = useDiagrams.getState()
    const memoryName = state.id === id ? state.name : undefined
    const previous = diagramBefore?.name ?? draft.diagram?.previous
    if (memoryName !== undefined && previous !== undefined && memoryName !== previous) {
      draft.diagram = { previous, saved: memoryName }
      draft.inMemoryOnly = true
    }
  }
  const systemAfter = diagramAfter ? savedAfter.systems[diagramAfter.systemId] : undefined
  if (systemBefore !== undefined && systemAfter !== undefined && systemAfter.name !== systemBefore.name) {
    const previous = draft.system?.id === systemBefore.id && systemBefore.name === draft.system.saved ? draft.system.previous : systemBefore.name
    draft.system = { id: systemBefore.id, previous, saved: systemAfter.name }
  }
  return true
}

/**
 * Reverts the diagram and, when this input renamed an untitled system's root diagram, its system
 * name too — each only if storage still holds the name this input wrote.
 */
export function cancelRenameDraft(
  draft: RenameDraft,
  id: string,
  restoreDiagram: (name: string | null) => void,
): void {
  const { diagrams, systems } = keptSave()
  const storedName = diagrams.find((entry) => entry.id === id)?.name
  let restoredDiagram: string | null = null
  if (draft.diagram !== null && draft.diagram.saved !== draft.diagram.previous) {
    if (draft.inMemoryOnly) {
      const state = useDiagrams.getState()
      if (storedName === draft.diagram.previous && state.id === id && state.name === draft.diagram.saved) {
        restoredDiagram = draft.diagram.previous
      }
    } else if (storedName === draft.diagram.saved) {
      restoredDiagram = draft.diagram.previous
    }
  }
  restoreDiagram(restoredDiagram)
  // Restore the system after the diagram so an untitled system is not renamed again as a side effect.
  const system = draft.system
  if (system !== null && systems[system.id]?.name === system.saved) {
    useDiagrams.getState().renameSystem(system.id, system.previous)
  }
}
