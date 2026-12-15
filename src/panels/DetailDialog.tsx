import { SquareStack } from 'lucide-react'
import { useState } from 'react'
import { aroundOf } from '../model/detail.ts'
import { sortedLayers } from '../model/layers.ts'
import type { Model, ModelNode } from '../model/types.ts'
import { diagramsKept, useDiagrams } from '../state/diagrams.ts'
import { childOfBlock } from '../io/systems.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import type { DetailRequest } from '../state/ui.ts'
import { Dialog } from './Dialog.tsx'

/**
 * Asks what to call a diagram started from a block, or one that blocks are moved to. Nothing is
 * made until the name is given. See `startDetail` and `move` among the diagrams.
 */
export function DetailDialog() {
  const request = useUi((state) => state.detail)
  // Each ask starts afresh, so nothing typed for one is kept for the next.
  if (!request) return null
  return <Ask key={request.kind === 'start' ? `start:${request.block}` : `move:${request.blocks.join(',')}`} request={request} />
}

function Ask({ request }: { request: DetailRequest }) {
  const model = useDiagram((state) => state.model)
  const { startDetail, move } = useDiagrams.getState()
  const start = request.kind === 'start'
  const block = start ? model.nodes.find((node) => node.id === request.block) : undefined
  const blocks = model.nodes.filter((node) => (request.kind === 'start' ? node.id === request.block : request.blocks.includes(node.id)))
  const around = block ? aroundOf(model, block.id) : { feeds: [], fed: [] }
  const [name, setName] = useState(() => suggestedName(model, blocks))
  const [withAround, setWithAround] = useState(true)

  const close = () => useUi.getState().setDetail(null)
  const go = () => {
    close()
    if (request.kind === 'start') void startDetail(request.block, name, withAround)
    else void move(request.blocks, name)
  }

  // What the block is already the inside of, if anything: the new diagram takes its place.
  const already = start && request.block ? childOfBlock(useDiagrams.getState().id, request.block, diagramsKept()) : undefined
  const sides = [
    ...(around.feeds.length > 0 ? [`${around.feeds.length} that ${around.feeds.length === 1 ? 'feeds' : 'feed'} it on the left`] : []),
    ...(around.fed.length > 0 ? [`${around.fed.length} that it ${around.fed.length === 1 ? 'feeds' : 'feeds'} on the right`] : []),
  ]
  const one = blocks.length === 1

  return (
    <Dialog title={start ? 'Start a diagram for this block' : 'Move to a new diagram'} onClose={close}>
      <form
        className="dialog__form"
        onSubmit={(event) => {
          event.preventDefault()
          go()
        }}
      >
        {start ? (
          <p className="dialog__text">
            The block carries a marker that opens the new diagram{already ? `, instead of “${already.name}”, which stays as it is` : ''}.
          </p>
        ) : (
          <p className="dialog__text">
            Here, one group takes the place of the {one ? 'block' : 'blocks'} and opens the new diagram. Every connection to the rest is kept.
          </p>
        )}
        <label className="field">
          <span className="field__label">Name</span>
          <input id="detail-name" className="text-input" data-first value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        {start && sides.length > 0 && (
          <label className="choice">
            <input id="detail-around" type="checkbox" checked={withAround} onChange={(event) => setWithAround(event.target.checked)} />
            <span>
              Begin with the blocks around it: {sides.join(', and ')}.
            </span>
          </label>
        )}
        {start && sides.length === 0 && <p className="dialog__text">Nothing is joined to this block yet, so the new diagram begins with only a frame for its parts.</p>}
        <div className="dialog__actions">
          <button type="button" className="button" onClick={close}>
            Cancel
          </button>
          <button type="submit" className="button button--primary">
            <SquareStack size={14} aria-hidden="true" />
            {start ? 'Start and open it' : 'Move and open it'}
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
