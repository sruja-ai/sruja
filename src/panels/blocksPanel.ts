import { useUi } from '../state/ui.ts'

/** The id of the button on the canvas that shows the blocks panel where the window has no room for it. */
export const BLOCKS_BUTTON_ID = 'show-blocks-panel'

/** Focuses the element once the panel has been drawn or taken away. The pressed button goes with that change, and the focus with it. */
function focusOnceDrawn(id: string): void {
  requestAnimationFrame(() => document.getElementById(id)?.focus())
}

/** Shows the blocks panel on its blocks, whichever tab it was left on, with the focus on their tab. */
export function showBlocksPanel(): void {
  const ui = useUi.getState()
  ui.setPaletteTab('blocks')
  ui.togglePalette()
  focusOnceDrawn('palette-tab-blocks')
}

/** Hides the blocks panel and gives the focus to the button on the canvas that shows it again. */
export function hideBlocksPanel(): void {
  useUi.getState().togglePalette()
  focusOnceDrawn(BLOCKS_BUTTON_ID)
}
