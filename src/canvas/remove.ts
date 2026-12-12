import { isGroup } from '../model/groups.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'

/**
 * Removes what is named: the Delete key, cut, the menu and the inspector all come through here.
 * A group with blocks inside it is not removed at once. The person is asked whether they go too,
 * or move up a level, so nothing inside a group is ever removed without them saying so.
 */
export function requestRemoval(nodes: readonly string[], edges: readonly string[]): void {
  const { model } = useDiagram.getState()
  const holds = model.nodes.some((node) => nodes.includes(node.id) && isGroup(node) && model.nodes.some((block) => block.parent === node.id))

  if (holds) useUi.getState().setRemoving({ nodes: [...nodes], edges: [...edges] })
  else useDiagram.getState().removeElements(nodes, edges)
}
