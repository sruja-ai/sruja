import { isGroup } from '../model/groups.ts'
import { descendants } from '../model/groups.ts'
import { childrenOfBlock, hangingWithBlocks } from '../io/systems.ts'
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
export function requestRemoval(nodes: readonly string[], edges: readonly string[], options: { withContents?: boolean; cutting?: boolean } = {}): void {
  const ui = useUi.getState()
  // Nothing changes in what is only looked at, and nothing in a talk.
  if (ui.viewOnly || ui.presenting !== null) return
  const { model } = useDiagram.getState()
  // Everything the removal would take: the blocks named, and, when the contents go with them, everything inside a named group.
  const taken = options.withContents ? [...nodes, ...nodes.flatMap((id) => descendants(model, id))] : [...nodes]
  const openId = useDiagrams.getState().id
  const kept = diagramsKept()
  // A block diagrams hang from — its inside, or its named views (roadmap #199) — cannot leave without them.
  const withInside = taken.filter((blockId) => childrenOfBlock(openId, blockId, kept).length > 0)
  // A cut keeps nothing behind: a block with an inside cannot leave the canvas without the diagram
  // beneath it going too, and a cut that takes a subtree with it is a deletion, not a cut. The copy
  // stays on the clipboard, the block stays where it is, and the word says so.
  if (options.cutting && withInside.length > 0) {
    ui.toast('info', 'A block with a diagram inside cannot be cut, so it was copied instead. Delete it if you want the inside to go too.')
    return
  }
  if (withInside.length > 0) {
    // Everything named stands in the ask, so the answer takes the whole selection: the plain blocks
    // and the edges with the insides, never around them.
    const blocks = model.nodes
      .filter((node) => taken.includes(node.id))
      .map((node) => ({ id: node.id, name: node.name }))
    // The one list the removal takes, so the ask says what really goes.
    const diagrams = hangingWithBlocks(openId, withInside, kept).length
    ui.setDeleting({ kind: 'blocks', blocks, edges: [...edges], ...(options.withContents ? { withContents: true } : {}), diagrams })
    return
  }

  const holds = model.nodes.some((node) => nodes.includes(node.id) && isGroup(node) && model.nodes.some((block) => block.parent === node.id))

  if (holds && !options.withContents) ui.setRemoving({ nodes: [...nodes], edges: [...edges] })
  else if (options.withContents) useDiagram.getState().removeWithContents(nodes, edges)
  else useDiagram.getState().removeElements(nodes, edges)
}
