import { useUi } from '../state/ui.ts'

/** The id of the button on the canvas that shows the blocks panel where the window has no room for it. */
export const BLOCKS_BUTTON_ID = 'show-blocks-panel'

/** Shows the blocks panel on its blocks, whichever tab it was left on, with the focus on their tab. */
export function showBlocksPanel(): void {
  const ui = useUi.getState()
  ui.setPaletteTab('blocks')
  ui.togglePalette()
  // The pressed button goes once the panel is drawn, and the focus with it.
  requestAnimationFrame(() => document.getElementById('palette-tab-blocks')?.focus())
}

/**
 * Hides the blocks panel and focuses the button on the canvas that shows it again. While the diagram is only looked at,
 * recorded or compared there is none, and the focus goes to More, which can show the panel too.
 */
export function hideBlocksPanel(): void {
  useUi.getState().togglePalette()
  requestAnimationFrame(() => {
    const button = document.getElementById(BLOCKS_BUTTON_ID) ?? document.querySelector<HTMLElement>('button[aria-label="More"]')
    button?.focus()
  })
}
