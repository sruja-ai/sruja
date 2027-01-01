import { Ungroup } from 'lucide-react'
import { descendants, isGroup } from '../model/groups.ts'
import { requestRemoval } from '../canvas/remove.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { Dialog } from './Dialog.tsx'

/** The question asked before a group that holds blocks is removed. See `canvas/remove.ts`. */
export function RemoveDialog() {
  const open = useUi((state) => state.removing)
  if (!open) return null
  return <RemoveSheet request={open} />
}

type Request = { nodes: string[]; edges: string[] }

function RemoveSheet({ request }: { request: Request }) {
  const model = useDiagram((state) => state.model)
  // Only the groups among what is being removed that hold something need asking about.
  const groups = model.nodes.filter((node) => request.nodes.includes(node.id) && isGroup(node) && model.nodes.some((block) => block.parent === node.id))
  const inside = new Set(groups.flatMap((group) => descendants(model, group.id)))
  const [first] = groups

  const close = () => useUi.getState().setRemoving(null)
  const keepBlocks = () => {
    close()
    useDiagram.getState().removeElements(request.nodes, request.edges)
  }
  const removeBlocks = () => {
    close()
    // Through the one funnel: a block with an inside among the contents is asked about, with the count.
    requestRemoval(request.nodes, request.edges, { withContents: true })
  }

  const one = inside.size === 1
  const title = groups.length === 1 ? `Delete the group "${first?.name}"?` : `Delete ${groups.length} groups?`

  return (
    <Dialog title={title} onClose={close}>
      <p className="dialog__text">
        {inside.size} {one ? 'block is' : 'blocks are'} inside. {one ? 'It can stay' : 'They can stay'} where {one ? 'it is' : 'they are'}, one level up, or go with
        the group.
      </p>
      <div className="dialog__actions">
        <button type="button" className="button button--quiet" onClick={close}>
          Cancel
        </button>
        <button type="button" className="button button--danger" onClick={removeBlocks}>
          Delete {one ? 'it' : 'them'} too
        </button>
        <button type="button" className="button button--primary" data-first onClick={keepBlocks}>
          <Ungroup size={14} aria-hidden="true" />
          Keep the {one ? 'block' : 'blocks'}
        </button>
      </div>
    </Dialog>
  )
}
