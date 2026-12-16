import { SquareStack } from 'lucide-react'
import { useState } from 'react'
import { sortedLayers } from '../model/layers.ts'
import type { Model, ModelNode } from '../model/types.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import type { DetailRequest } from '../state/ui.ts'
import { Dialog } from './Dialog.tsx'

/**
 * Asks what to call a diagram that blocks are moved to. (A child for one block is made by Zoom in,
 * with no ask: it is named after the block.) Nothing is made until the name is given. See `move`
 * among the diagrams.
 */
export function DetailDialog() {
  const request = useUi((state) => state.detail)
  // Each ask starts afresh, so nothing typed for one is kept for the next.
  if (!request) return null
  return <Ask key={`move:${request.blocks.join(',')}`} request={request} />
}

function Ask({ request }: { request: DetailRequest }) {
  const model = useDiagram((state) => state.model)
  const { move } = useDiagrams.getState()
  const blocks = model.nodes.filter((node) => request.blocks.includes(node.id))
  const [name, setName] = useState(() => suggestedName(model, blocks))

  const close = () => useUi.getState().setDetail(null)
  const go = () => {
    close()
    void move(request.blocks, name)
  }

  const one = blocks.length === 1

  return (
    <Dialog title="Move to a new diagram" onClose={close}>
      <form
        className="dialog__form"
        onSubmit={(event) => {
          event.preventDefault()
          go()
        }}
      >
        <p className="dialog__text">
          Here, one group takes the place of the {one ? 'block' : 'blocks'} and opens the new diagram. Every connection to the rest is kept.
        </p>
        <label className="field">
          <span className="field__label">Name</span>
          <input id="detail-name" className="text-input" data-first value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <div className="dialog__actions">
          <button type="button" className="button" onClick={close}>
            Cancel
          </button>
          <button type="submit" className="button button--primary">
            <SquareStack size={14} aria-hidden="true" />
            Move and open it
          </button>
        </div>
      </form>
    </Dialog>
  )
}

/** A name to begin with: the one layer the blocks share, or else the name of the first of them. */
function suggestedName(model: Model, blocks: readonly ModelNode[]): string {
  const [first] = blocks
  if (!first) return ''
  if (blocks.length > 1 && blocks.every((node) => node.layer === first.layer)) {
    const layer = sortedLayers(model.layers ?? []).find((own) => own.id === first.layer)
    if (layer) return layer.name
  }
  return first.name
}
