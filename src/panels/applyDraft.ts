import type { Model } from '../model/types.ts'
import { packRegistry } from '../packs/appRegistry.ts'
import { draftStructureProblem } from '../state/draftStructure.ts'
import { useDiagram } from '../state/store.ts'

/** Replaces the drawing with a reviewed draft, as one step to undo. Returns null when it did, or the reason it did not. */
export function applyDraft(base: Model, draft: Model): string | null {
  if (packRegistry.activeFor(draft.packs).leftOut.length) return 'Load the missing packs before applying this draft.'
  if (useDiagram.getState().commitDraft(base, draft)) return null
  return draftStructureProblem(base, draft) ?? 'Could not apply this draft. Check the current diagram and editing access.'
}
