import type { ReactFlowInstance } from '@xyflow/react'
import { lookAtBlocks } from '../canvas/focus.ts'
import { blocksOfTargets } from '../model/externalLinks.ts'
import type { ExternalLinkTarget } from '../model/externalLinks.ts'
import type { Model } from '../model/types.ts'
import { phoneWindow } from '../state/layout.ts'
import { useUi } from '../state/ui.ts'
import { selectLinkPlace } from './openLinkPlace.ts'

/** Opens a place that has a link, in the tab that shows it, with the focus on the same link there. The view it moves to is not saved. */
export function goToLinkPlace(target: ExternalLinkTarget, url: string, flow: ReactFlowInstance, model: Model): void {
  selectLinkPlace(target, url)
  lookAtBlocks(flow, blocksOfTargets([target], model))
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
  requestAnimationFrame(() => lookAtBlocks(flow, blocksOfTargets(targets, model)))
  document.querySelector<HTMLElement>('main.app__canvas')?.focus({ preventScroll: true })
}

/** Reports whether a scrollable list has hidden items above or below the visible frame. */
export function scrollEdgesOf(el: Pick<HTMLElement, 'scrollTop' | 'clientHeight' | 'scrollHeight'>): { above: boolean; below: boolean } {
  return {
    above: el.scrollTop > 1,
    below: el.scrollTop + el.clientHeight < el.scrollHeight - 1,
  }
}
