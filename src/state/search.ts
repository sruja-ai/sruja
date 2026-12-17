import { useDiagrams } from './diagrams.ts'
import { useDiagram } from './store.ts'
import { useUi } from './ui.ts'

/*
 * What a search does: puts the diagram a result is about on screen and picks the block, so the
 * canvas brings it into view once drawn.
 */

/**
 * Opens a diagram and chooses a block in it, as a search result or "Appears in" link asks (spec 19, N.3):
 * the diagram goes on screen, the block is selected, and the canvas brings it into view once drawn.
 */
export async function openSearchHit(hit: { diagramId: string; blockId: string }): Promise<void> {
  const diagrams = useDiagrams.getState()
  if (hit.diagramId !== diagrams.id) await diagrams.open(hit.diagramId)
  if (useDiagrams.getState().id !== hit.diagramId) return
  const model = useDiagram.getState().model
  if (!model.nodes.some((node) => node.id === hit.blockId)) return
  useUi.getState().select({ nodes: [hit.blockId] })
  useUi.getState().setFocusRequest({ diagramId: hit.diagramId, blockId: hit.blockId })
}
