import { flushSync } from 'react-dom'
import { requestRemoval } from '../canvas/remove.ts'
import type { AcceptedDeployed } from '../io/deployed/diff.ts'
import { childrenOfBlock } from '../io/systems.ts'
import type { Model } from '../model/types.ts'
import { diagramsKept, useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { editingLocked } from '../state/editingLock.ts'

/** Keep the evidence path for ordinary edits. A nested diagram needs the canvas confirmation and structural undo. */
export function removeMissingBlock(blockId: string, base: Model, apply: (accepted: AcceptedDeployed) => void) {
  const ui = useUi.getState()
  if (editingLocked(ui) || ui.staleTab || ui.presenting !== null || useDiagram.getState().model !== base) return
  if (!childrenOfBlock(useDiagrams.getState().id, blockId, diagramsKept()).length) {
    apply({ removeNodes: new Set([blockId]) })
    return
  }
  flushSync(() => ui.setComparing(false))
  requestRemoval([blockId], [])
}
