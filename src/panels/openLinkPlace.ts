import { blocksOfTargets } from '../model/externalLinks.ts'
import type { ExternalLinkTarget } from '../model/externalLinks.ts'
import { useDiagrams } from '../state/diagrams.ts'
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
  // The button pressed goes away with the form it was in. The next frame has the form of the place.
  requestAnimationFrame(() => {
    const link = [...document.querySelectorAll<HTMLElement>('.external-links__open')].find((one) => one.dataset.link === url)
    ;(link ?? document.getElementById(`tab-${tab}`))?.focus()
  })
}

/** Opens a place that has a link, in whichever diagram it is. Does nothing more when that diagram cannot be opened. */
export async function openLinkPlace(diagramId: string, target: ExternalLinkTarget, url: string): Promise<void> {
  const diagrams = useDiagrams.getState()
  if (diagramId !== diagrams.id) await diagrams.open(diagramId)
  if (useDiagrams.getState().id !== diagramId) return
  selectLinkPlace(target, url)
  // The canvas moves to the block once the diagram is drawn.
  const [blockId] = blocksOfTargets([target], useDiagram.getState().model)
  if (blockId !== undefined) useUi.getState().setFocusRequest({ diagramId, blockId })
}
