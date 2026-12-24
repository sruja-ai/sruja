import { PanelLeftOpen } from 'lucide-react'
import { BLOCKS_BUTTON_ID, showBlocksPanel } from '../panels/blocksPanel.ts'
import { useNoRoomForPanels } from '../state/layout.ts'
import { useUi } from '../state/ui.ts'

/**
 * The way to the blocks panel in a window with no room for both panels, where it starts put away. A wide window starts
 * with the panel on show, so there it was put away on purpose and only More brings it back.
 */
export function BlocksButton() {
  const open = useUi((state) => state.paletteOpen)
  const noRoom = useNoRoomForPanels()
  if (open || !noRoom) return null
  return (
    <button type="button" id={BLOCKS_BUTTON_ID} className="canvas-blocks" aria-label="Show the blocks panel" title="Show the blocks panel" onClick={showBlocksPanel}>
      <PanelLeftOpen size={16} aria-hidden="true" />
      <span className="canvas-blocks__name">Blocks</span>
    </button>
  )
}
