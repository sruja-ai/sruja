import { joinsLikeBlock } from '../model/groups.ts'
import { isNote } from '../model/notes.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import type { Tool } from '../state/ui.ts'

/** The block a link was started from because it was selected, until the next press. */
let sourceFromSelection: string | null = null

/** Chooses a tool. The connect tool starts its link from the selected block when exactly one is selected and can be joined. */
export function chooseTool(tool: Tool): void {
  const ui = useUi.getState()
  ui.setTool(tool)
  // Choosing Connect again leaves a link already started as it is, along with where it came from.
  if (tool === 'connect' && ui.linkFrom !== null) return
  sourceFromSelection = null
  if (tool !== 'connect') return
  const { nodes, edges } = ui.selected
  const [only] = nodes
  const block = nodes.length === 1 && edges.length === 0 ? useDiagram.getState().model.nodes.find((node) => node.id === only) : undefined
  if (block === undefined || !joinsLikeBlock(block)) return
  sourceFromSelection = block.id
  ui.setLinkFrom(block.id)
}

/**
 * A click on a block while the connect tool is chosen: the first click picks the block the link starts from, and the next,
 * on another block, joins the two. A second click on the same block, or one on something that cannot be joined, gives the
 * link up. For a note it is said why. A link started from the selection is kept on the first press on its own block, for
 * someone who picks that block as they would with nothing selected.
 */
export function connectClick(blockId: string): void {
  const ui = useUi.getState()
  const pickedFromSelection = sourceFromSelection === blockId && ui.linkFrom === blockId
  sourceFromSelection = null
  if (pickedFromSelection) return
  const thing = useDiagram.getState().model.nodes.find((candidate) => candidate.id === blockId)
  if (!thing) return
  if (!joinsLikeBlock(thing)) {
    // The connect tool landed on something that cannot be joined. The link is given up, and for a note it is said why.
    ui.setLinkFrom(null)
    if (isNote(thing)) ui.toast('info', 'A note is only words beside the diagram. Nothing joins to it.')
    return
  }
  if (ui.linkFrom === null) {
    ui.setLinkFrom(blockId)
    return
  }
  if (ui.linkFrom !== blockId) useDiagram.getState().addConnection(ui.linkFrom, blockId)
  ui.setLinkFrom(null)
}
