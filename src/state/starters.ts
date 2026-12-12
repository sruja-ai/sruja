import { centredOn, extentOf } from '../model/clipboard.ts'
import { clearAt } from '../model/overlaps.ts'
import type { Point } from '../model/ops.ts'
import type { Offered } from '../packs/resolve.ts'
import type { Starter } from '../packs/types.ts'
import { useDiagram } from './store.ts'
import { useUi } from './ui.ts'

/**
 * Puts a piece into the diagram with its middle at a point, such as the middle of the view, and
 * further down or up when something is already there. One undo step. What it added at the top
 * level is then selected, and the canvas brings it into view if any of it is off screen.
 */
export function dropIn(starter: Offered<Starter>, centre: Point): void {
  const { model, paste } = useDiagram.getState()
  const { model: added, nodeIds } = paste(starter.diagram, clearAt(model, centredOn(starter.diagram, centre), extentOf(starter.diagram)))
  const onTop = added.nodes.filter((node) => nodeIds.includes(node.id) && node.parent === undefined).map((node) => node.id)

  useUi.getState().select({ nodes: onTop }, { keepTab: true })
  useUi.getState().setShowRequest(nodeIds)
  useUi.getState().toast('success', `Added "${starter.name}".`)
}
