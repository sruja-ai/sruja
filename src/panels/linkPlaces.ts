import type { ReactFlowInstance } from '@xyflow/react'
import { revealTarget } from '../canvas/focus.ts'
import type { ExternalLinkTarget } from '../model/externalLinks.ts'
import type { Model } from '../model/types.ts'
import { phoneWindow } from '../state/layout.ts'
import { useUi } from '../state/ui.ts'

/** Selects a place that has a link and shows its properties, with the focus on the same link there. */
export function goToLinkPlace(target: ExternalLinkTarget, url: string, flow: ReactFlowInstance, model: Model): void {
  if (target.kind === 'diagram') useUi.getState().select({}, { keepTab: true })
  else revealTarget(target.id, flow, model)
  // The button pressed goes away with the form it was in. The next frame has the form of the place.
  requestAnimationFrame(() => {
    const link = [...document.querySelectorAll<HTMLElement>('.external-links__open')].find((one) => one.dataset.link === url)
    ;(link ?? document.getElementById('tab-properties'))?.focus()
  })
}

/** Selects every block and connection given and brings them into view, with the focus on the canvas so that Escape clears the selection. */
export function showLinkPlaces(targets: readonly ExternalLinkTarget[], model: Model): void {
  const ui = useUi.getState()
  const nodes = targets.flatMap((target) => (target.kind === 'block' ? [target.id] : []))
  const edges = targets.flatMap((target) => (target.kind === 'connection' ? [target.id] : []))
  const ends = model.edges.filter((edge) => edges.includes(edge.id)).flatMap((edge) => [edge.from, edge.to])
  ui.select({ nodes, edges }, { keepTab: true })
  // On a phone the panel covers the canvas.
  if (phoneWindow() && ui.panelOpen) ui.togglePanel()
  ui.setShowRequest([...new Set([...nodes, ...ends])])
  document.querySelector<HTMLElement>('main.app__canvas')?.focus({ preventScroll: true })
}
