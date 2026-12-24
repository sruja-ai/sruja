import { Pencil } from 'lucide-react'
import { useUi } from '../state/ui.ts'
import { IconButton } from './IconButton.tsx'

/** What the Blocks tab shows while the diagram is view-only: why no block can be added, and the way to edit. The rail has room for the button alone. */
export function PaletteViewOnly({ iconsOnly }: { iconsOnly: boolean }) {
  const edit = () => {
    useUi.getState().toggleViewOnly()
    // The pressed button goes once the blocks are drawn, and the focus with it.
    requestAnimationFrame(() => document.getElementById('palette-tab-blocks')?.focus())
  }
  if (iconsOnly) {
    return (
      <IconButton label="Edit diagram" onClick={edit}>
        <Pencil size={16} />
      </IconButton>
    )
  }
  return (
    <div className="palette__empty">
      <p>This diagram is view-only, so no block can be added.</p>
      <button type="button" className="button" onClick={edit}>
        Edit diagram
      </button>
    </div>
  )
}
