import { useDiagram } from '../state/store.ts'
import { clearBlockFocus } from './blockFocus.ts'
import { directConnections } from './directConnections.ts'
import './block-focus.css'
import type { Model } from '../model/types.ts'

/** Names the block the rest of the diagram is faded around, and offers the whole diagram back. */
export function BlockFocusPill({ blockId }: { blockId: string }) {
  const model: Model = useDiagram((state) => state.model)
  const name = model.nodes.find((node) => node.id === blockId)?.name.trim() || 'this block'
  const connections = directConnections(blockId, model.nodes, model.edges)
  const incomingCount = connections.incoming.reduce((total, neighbor) => total + neighbor.count, 0)
  const outgoingCount = connections.outgoing.reduce((total, neighbor) => total + neighbor.count, 0)
  const connectionCount = incomingCount + outgoingCount + connections.selfLoops
  return (
    // The canvas already announces the selection, so this is not a live region.
    <div className="canvas-block-focus" role="group" aria-label="Block focus">
      <span className="canvas-block-focus__words" title={name}>
        Focusing <strong>{name}</strong>
      </span>
      <details className="canvas-block-focus__connections">
        <summary aria-label={`Connections, ${connectionCount} total edges, ${incomingCount} incoming, ${outgoingCount} outgoing${connections.selfLoops ? `, ${connections.selfLoops} self-loops` : ''}`}>
          Connections <span aria-hidden="true">{connectionCount}</span>
        </summary>
        <div className="canvas-block-focus__connections-panel">
          <section aria-label="Incoming connections">
            <strong>Incoming</strong>
            {connections.incoming.length ? <ul>{connections.incoming.map((neighbor) => <li key={neighbor.id}><span>{neighbor.name}</span>{neighbor.count > 1 && <small>{neighbor.count} connections</small>}</li>)}</ul> : <p>None</p>}
          </section>
          <section aria-label="Outgoing connections">
            <strong>Outgoing</strong>
            {connections.outgoing.length ? <ul>{connections.outgoing.map((neighbor) => <li key={neighbor.id}><span>{neighbor.name}</span>{neighbor.count > 1 && <small>{neighbor.count} connections</small>}</li>)}</ul> : <p>None</p>}
          </section>
          {connections.selfLoops > 0 && <p className="canvas-block-focus__self-loops">Self-loops <small>{connections.selfLoops}</small></p>}
        </div>
      </details>
      <button type="button" className="canvas-block-focus__show-all" aria-keyshortcuts="Escape" onClick={() => clearBlockFocus(blockId)}>
        Show all
      </button>
      <span className="canvas-block-focus__key" aria-hidden="true">
        <kbd>Esc</kbd>
      </span>
    </div>
  )
}
