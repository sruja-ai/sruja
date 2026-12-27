import { blocksOfTargets } from '../model/externalLinks.ts'
import type { ExternalLinkTarget } from '../model/externalLinks.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { noRoomForPanels, phoneWindow } from '../state/layout.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'

/*
 * Kept apart from linkPlaces.ts, which moves the camera itself: a sheet that is loaded on demand
 * and imports the canvas moves the canvas code into the chunk every visit loads.
 */

/** Selects a place that has a link and shows its tab, with the focus on the same link there. */
export function selectLinkPlace(target: ExternalLinkTarget, url: string): void {
  const ui = useUi.getState()
  const tab = target.kind === 'flow' ? 'flows' : 'properties'
  ui.select(target.kind === 'block' ? { nodes: [target.id] } : target.kind === 'connection' ? { edges: [target.id] } : {}, { keepTab: true })
  ui.setTab(tab)
  if (target.kind === 'flow') ui.setFlow(target.id)
  // Beside the canvas the panel would close with the selection, and take the link with it.
  if (!noRoomForPanels()) useUi.setState((state) => ({ panelOpen: true, panelsChosen: { ...state.panelsChosen, panel: true } }))
  // The button pressed goes away with the form it was in. The next frame has the form of the place.
  requestAnimationFrame(() => {
    const link = [...document.querySelectorAll<HTMLElement>('.external-links__open')].find((one) => one.dataset.link === url)
    ;(link ?? document.getElementById(`tab-${tab}`))?.focus()
  })
}

/** Puts a diagram on screen. Returns false when it cannot be opened, or another was opened meanwhile. */
async function showDiagram(diagramId: string): Promise<boolean> {
  const diagrams = useDiagrams.getState()
  if (diagramId !== diagrams.id) await diagrams.open(diagramId)
  return useDiagrams.getState().id === diagramId
}

/** Opens a place that has a link, in whichever diagram it is. The view it moves to is not saved. Does nothing more when that diagram cannot be opened. */
export async function openLinkPlace(diagramId: string, target: ExternalLinkTarget, url: string): Promise<void> {
  if (!(await showDiagram(diagramId))) return
  selectLinkPlace(target, url)
  // The canvas moves once the diagram is drawn.
  const blocks = blocksOfTargets([target], useDiagram.getState().model)
  if (blocks[0] !== undefined) useUi.getState().setFocusRequest({ diagramId, blockId: blocks[0], look: blocks })
}

/** Opens a block of an impact path, in whichever diagram it is, with the focus on the block. The view it moves to is not saved. */
export async function openImpactBlock({ diagramId, blockId }: { diagramId: string; blockId: string }): Promise<void> {
  if (!(await showDiagram(diagramId))) return
  if (!useDiagram.getState().model.nodes.some((node) => node.id === blockId)) return
  const ui = useUi.getState()
  ui.select({ nodes: [blockId] })
  // On a phone the panel covers the canvas.
  if (phoneWindow() && useUi.getState().panelOpen) ui.togglePanel()
  ui.setFocusRequest({ diagramId, blockId, look: [blockId], takesFocus: true })
}
