import type { ReactFlowInstance } from '@xyflow/react'
import { lookAtBlocks } from '../canvas/focus.ts'
import type { ExternalLinkTarget } from '../model/externalLinks.ts'
import type { Model } from '../model/types.ts'
import { phoneWindow } from '../state/layout.ts'
import { useUi } from '../state/ui.ts'

/** Opens a place that has a link, in the tab that shows it, with the focus on the same link there. The view it moves to is not saved. */
export function goToLinkPlace(target: ExternalLinkTarget, url: string, flow: ReactFlowInstance, model: Model): void {
  const ui = useUi.getState()
  const tab = target.kind === 'flow' ? 'flows' : 'properties'
  ui.select(target.kind === 'block' ? { nodes: [target.id] } : target.kind === 'connection' ? { edges: [target.id] } : {}, { keepTab: true })
  ui.setTab(tab)
  if (target.kind === 'flow') ui.setFlow(target.id)
  lookAtBlocks(flow, blocksOf([target], model))
  // The button pressed goes away with the form it was in. The next frame has the form of the place.
  requestAnimationFrame(() => {
    const link = [...document.querySelectorAll<HTMLElement>('.external-links__open')].find((one) => one.dataset.link === url)
    ;(link ?? document.getElementById(`tab-${tab}`))?.focus()
  })
}

/** Selects every block and connection given and shows them, with the focus on the canvas so that Escape clears the selection. The view it moves to is not saved. */
export function showLinkPlaces(targets: readonly ExternalLinkTarget[], flow: ReactFlowInstance, model: Model): void {
  const ui = useUi.getState()
  const nodes = targets.flatMap((target) => (target.kind === 'block' ? [target.id] : []))
  const edges = targets.flatMap((target) => (target.kind === 'connection' ? [target.id] : []))
  ui.select({ nodes, edges }, { keepTab: true })
  // On a phone the panel covers the canvas.
  if (phoneWindow() && ui.panelOpen) ui.togglePanel()
  // The next frame has the panel put away, and what else stands over the canvas in its place.
  requestAnimationFrame(() => lookAtBlocks(flow, blocksOf(targets, model)))
  document.querySelector<HTMLElement>('main.app__canvas')?.focus({ preventScroll: true })
}

/** Reports whether a scrollable list has hidden items above or below the visible frame. */
export function scrollEdgesOf(el: Pick<HTMLElement, 'scrollTop' | 'clientHeight' | 'scrollHeight'>): { above: boolean; below: boolean } {
  return {
    above: el.scrollTop > 1,
    below: el.scrollTop + el.clientHeight < el.scrollHeight - 1,
  }
}

/** Returns the blocks among the places, and both ends of each connection among them. */
function blocksOf(targets: readonly ExternalLinkTarget[], model: Model): string[] {
  const ends = model.edges.filter((edge) => targets.some((target) => target.kind === 'connection' && target.id === edge.id)).flatMap((edge) => [edge.from, edge.to])
  return [...new Set([...targets.flatMap((target) => (target.kind === 'block' ? [target.id] : [])), ...ends])]
}
