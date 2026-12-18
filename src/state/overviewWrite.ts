import * as overview from '../model/overview.ts'
import type { OverviewMeta } from '../model/types.ts'
import { topOf } from '../io/systemMap.ts'
import { diagramsKept, diagramsWithLive, useDiagrams } from './diagrams.ts'
import { useDiagram } from './store.ts'

/*
 * Where the overview words of a system are written (roadmap #206): always on the system's top
 * diagram. When the top is the diagram on screen the words go in as one undoable step, like every
 * edit of a drawing; when it is another one, its kept model is written directly, and the drawing
 * on screen and its undo step stay as they are.
 */

/** Writes the overview words of the system the open diagram hangs in. Nothing when nothing is open. */
export function setSystemOverview(meta: OverviewMeta | undefined): void {
  const diagrams = useDiagrams.getState()
  if (diagrams.id === '') return
  const open = useDiagram.getState()
  const members = diagramsWithLive(diagrams.id, open.model, diagramsKept(), diagrams.name)
  const rootId = topOf(members, diagrams.id)
  if (rootId === diagrams.id) {
    // The top is the diagram on screen: one undoable step, like every edit of the drawing.
    open.setOverviewWords(meta)
    return
  }
  const root = diagramsKept().find((one) => one.id === rootId)
  if (root) useDiagrams.getState().updateStoredModel(rootId, overview.setOverviewMeta(root.model, meta))
}
