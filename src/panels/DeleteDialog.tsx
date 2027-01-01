import { useState } from 'react'
import { flushSync } from 'react-dom'
import { Trash } from 'lucide-react'
import { useDiagrams } from '../state/diagrams.ts'
import { useUi } from '../state/ui.ts'
import type { DeleteRequest } from '../state/ui.ts'
import { Dialog } from './Dialog.tsx'

/**
 * The ask before diagrams go: a block with an inside (and everything beneath it), one diagram taken
 * away on its own, or a whole system. Nothing changes until the answer, and Cancel changes nothing
 * at all. The system's ask wants the name typed, so a slip of the key takes nothing away.
 */
export function DeleteDialog() {
  const request = useUi((state) => state.deleting)
  if (!request) return null
  return <Ask key={askOf(request)} request={request} />
}

/** One ask per request, so nothing typed for one is kept for the next. */
const askOf = (request: DeleteRequest): string =>
  request.kind === 'blocks' ? `blocks:${request.blocks.map((block) => block.id).join(',')}` : request.kind === 'diagram' ? `diagram:${request.diagramId}` : `system:${request.systemId}`

function Ask({ request }: { request: DeleteRequest }) {
  const [typed, setTyped] = useState('')
  const close = () => useUi.getState().setDeleting(null)
  const go = () => {
    // Closed before anything is deleted, so the focus goes back to the control that asked while it is still in the page.
    flushSync(close)
    const { deleteDiagrams, removeBlocksCascade, deleteSystem } = useDiagrams.getState()
    if (request.kind === 'blocks') void removeBlocksCascade(request.blocks.map((block) => block.id), request.edges)
    else if (request.kind === 'diagram') void deleteDiagrams([request.diagramId])
    else void deleteSystem(request.systemId)
  }

  const many = request.kind === 'blocks' && request.blocks.length > 1
  const title =
    request.kind === 'blocks'
      ? many
        ? `Delete ${request.blocks.length} blocks?`
        : `Delete ${request.blocks[0]?.name ?? 'this block'}?`
      : `Delete ${request.name}?`

  return (
    <Dialog title={title} onClose={close}>
      {request.kind === 'blocks' && (
        <p className="dialog__text">
          {request.diagrams === 1 ? 'This block contains 1 diagram.' : `This block contains ${request.diagrams} diagrams.`} Deleting{' '}
          {many ? 'them will also delete' : 'it will also delete'}{' '}
          {request.diagrams === 1
            ? 'the diagram and its contents.'
            : `all ${request.diagrams} diagrams and their contents.`}
        </p>
      )}
      {request.kind === 'diagram' && (
        <p className="dialog__text">
          {request.diagrams === 1
            ? 'The diagram goes. The block it hangs from stays.'
            : `The diagram and the ${request.diagrams - 1} beneath it go. The block it hangs from stays.`}
        </p>
      )}
      {request.kind === 'system' && (
        <>
          <p className="dialog__text">
            {request.diagrams === 1
              ? 'The system and its 1 diagram go, and everything drawn in them.'
              : `The system and its ${request.diagrams} diagrams go, and everything drawn in them.`}
          </p>
          <label className="field">
            <span className="field__label">{`Type "${request.name}" to confirm`}</span>
            <input id="delete-system-name" className="text-input" data-first value={typed} onChange={(event) => setTyped(event.target.value)} />
          </label>
        </>
      )}
      <div className="dialog__actions">
        <button type="button" className="button button--quiet" data-first onClick={close}>
          Cancel
        </button>
        <button
          type="button"
          className="button button--danger"
          disabled={request.kind === 'system' && typed !== request.name}
          onClick={go}
        >
          <Trash size={14} aria-hidden="true" />
          {request.kind === 'blocks' ? 'Delete all' : request.kind === 'diagram' ? 'Delete diagram' : 'Delete system'}
        </button>
      </div>
    </Dialog>
  )
}
