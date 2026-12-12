import { joinsLikeBlock } from '../model/groups.ts'
import { isNote } from '../model/notes.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'

/**
 * A click on a block while the connect tool is chosen: the first click picks the block the link starts from, and the next,
 * on another block, joins the two. A second click on the same block, or one on something that cannot be joined, gives the
 * link up. For a note it is said why.
 */
export function connectClick(blockId: string): void {
  const ui = useUi.getState()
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
