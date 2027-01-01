import { useUi } from '../state/ui.ts'
import { useDiagram } from '../state/store.ts'
import { describeConnection } from '../model/connections.ts'
import './block-focus.css'

/** Names the connection picked out by a Review jump, and offers the whole diagram back. */
export function ConnectionFocusPill({ edgeId }: { edgeId: string }) {
  const model = useDiagram((state) => state.model)
  const edge = model.edges.find((item) => item.id === edgeId)
  const label = edge ? `Connection: ${describeConnection(edge, model.nodes.find((node) => node.id === edge.from)?.name ?? edge.from, model.nodes.find((node) => node.id === edge.to)?.name ?? edge.to)}` : 'this connection'
  if (!edge) return null

  return (
    <div className="canvas-block-focus" role="group" aria-label="Connection focus">
      <span className="canvas-block-focus__words" title={label}>Focusing <strong>{label}</strong></span>
      <button
        type="button"
        className="canvas-block-focus__show-all"
        aria-keyshortcuts="Escape"
        onClick={() => {
          useUi.getState().select({})
          document.querySelector<HTMLElement>(`.react-flow__edge[data-id="${CSS.escape(edgeId)}"]`)?.focus({ preventScroll: true })
        }}
      >
        Show all
      </button>
      <span className="canvas-block-focus__key" aria-hidden="true"><kbd>Esc</kbd></span>
    </div>
  )
}
