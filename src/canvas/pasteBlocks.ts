import type { ReactFlowInstance } from '@xyflow/react'
import type { Clipboard } from '../model/clipboard.ts'
import type { Point } from '../model/ops.ts'
import { takeReturningCut } from '../state/copied.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { editingLocked } from '../state/editingLock.ts'
import { useUi } from '../state/ui.ts'
import { fitWithoutZoomingIn, FIT_ROOM, fullyOnScreen } from './focus.ts'

/**
 * Pastes and selects blocks, with the top-left corner at a point when one is given. A cut pasted back into its own
 * diagram keeps its ids, so what hangs from a block stays hanging from it. Custom types that came with clipboard
 * text are checked first; nothing is pasted when another diagram was opened meanwhile.
 */
export async function pasteBlocks(flow: ReactFlowInstance, clipboard: Clipboard, at?: Point): Promise<void> {
  const { id } = useDiagrams.getState()
  let checked = clipboard
  if (clipboard.uncheckedTypes) {
    const { packs } = useDiagram.getState()
    try {
      const { checkedClipboard } = await import('../io/clipboardDefinitions.ts')
      checked = await checkedClipboard(clipboard, packs)
    } catch {
      useUi.getState().toast('info', 'The blocks were pasted without their custom types, because part of the app could not be loaded. Check the connection, then reload the page.')
    }
    const ui = useUi.getState()
    if (editingLocked(ui) || ui.overview || useDiagrams.getState().id !== id) return
  }
  // A cut is recognised by its blocks as they were read, before their types were checked and added.
  const result = useDiagram.getState().paste(checked, at, takeReturningCut(id, clipboard))
  showPasted(flow, result.nodeIds, result.edgeIds)
}

/** Selects what was just pasted without leaving the open tab, and brings it into view when it is off screen. */
export function showPasted(flow: ReactFlowInstance, nodeIds: readonly string[], edgeIds: readonly string[]): void {
  useUi.getState().select({ nodes: [...nodeIds], edges: [...edgeIds] }, { keepTab: true })
  if (nodeIds.length === 0 || fullyOnScreen(flow, nodeIds, 24)) return
  fitWithoutZoomingIn(flow, 300, FIT_ROOM, nodeIds)
}
