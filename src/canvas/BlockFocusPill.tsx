import { useDiagram } from '../state/store.ts'
import { clearBlockFocus } from './blockFocus.ts'
import './block-focus.css'

/** Names the block the rest of the diagram is faded around, and offers the whole diagram back. */
export function BlockFocusPill({ blockId }: { blockId: string }) {
  const name = useDiagram((state) => state.model.nodes.find((node) => node.id === blockId)?.name.trim()) || 'this block'
  return (
    // The canvas already announces the selection, so this is not a live region.
    <div className="canvas-block-focus" role="group" aria-label="Block focus">
      <span className="canvas-block-focus__words" title={name}>
        Focusing <strong>{name}</strong>
      </span>
      <button type="button" className="canvas-block-focus__show-all" aria-keyshortcuts="Escape" onClick={() => clearBlockFocus(blockId)}>
        Show all
      </button>
      <span className="canvas-block-focus__key" aria-hidden="true">
        <kbd>Esc</kbd>
      </span>
    </div>
  )
}
