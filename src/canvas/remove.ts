import { isGroup } from '../model/groups.ts'
import { descendants } from '../model/groups.ts'
import { childOfBlock, descendantIds } from '../io/systems.ts'
import { diagramsKept, useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'

/**
 * Removes what is named: the Delete key, cut, the menu and the inspector all come through here.
 * A block that has an inside never goes without the ask that says how many diagrams go with it —
 * however the removal was asked for, and however many blocks ride with it. A group with blocks
 * inside it is not removed at once either: the person is asked whether they go too, or move up a
 * level, so nothing inside a group is ever removed without them saying so.
 */
export function requestRemoval(nodes: readonly string[], edges: readonly string[], withContents = false): void {
  const ui = useUi.getState()
  // Nothing changes in what is only looked at, and nothing in a talk.
  if (ui.viewOnly || ui.presenting !== null) return
  const { model } = useDiagram.getState()
  // Everything the removal would take: the blocks named, and, when the contents go with them, everything inside a named group.
  const taken = withContents ? [...nodes, ...nodes.flatMap((id) => descendants(model, id))] : [...nodes]
  // A block with an inside is the one ask that comes first, with the count of the whole subtree.
  const openId = useDiagrams.getState().id
  const kept = diagramsKept()
  const withInside = taken.filter((blockId) => childOfBlock(openId, blockId, kept) !== undefined)
  if (withInside.length > 0) {
    const blocks = model.nodes
      .filter((node) => withInside.includes(node.id))
      .map((node) => ({ id: node.id, name: node.name }))
    const diagrams = new Set(
      withInside.flatMap((blockId) => {
        const child = childOfBlock(openId, blockId, kept)!
        return [child.id, ...descendantIds(child.id, kept)]
      }),
    ).size
    ui.setDeleting({ kind: 'blocks', blocks, diagrams })
    return
  }

  const holds = model.nodes.some((node) => nodes.includes(node.id) && isGroup(node) && model.nodes.some((block) => block.parent === node.id))

  if (holds && !withContents) ui.setRemoving({ nodes: [...nodes], edges: [...edges] })
  else if (withContents) useDiagram.getState().removeWithContents(nodes, edges)
  else useDiagram.getState().removeElements(nodes, edges)
}
