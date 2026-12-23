import { clipboardText, readClipboard } from '../io/systemClipboard.ts'
import type { Clipboard } from '../model/clipboard.ts'

/*
 * What was copied in this tab. It stands in for the system clipboard when that cannot be written
 * or read, so copy and paste work without a clipboard permission.
 */

type Copy = { text: string; reachedSystem: boolean }

let copied: Copy | null = null

export const copiedInTab = {
  /** Remembers what was copied. It is owed to the system clipboard until it is known to have arrived there. */
  keep: (text: string): void => {
    copied = { text, reachedSystem: false }
  },
  reachedSystem: (text: string): void => {
    if (copied?.text === text) copied.reachedSystem = true
  },
  /** What was copied in this tab, if anything. */
  current: (): Copy | null => copied,
  /** Forgets it, because leaving the page means the system clipboard may hold something else since. */
  forget: (): void => {
    copied = null
  },
}

/** The last cut, until something else is copied or a paste uses it: the diagram it was made in and the blocks as a paste reads them. */
let lastCut: { diagramId: string; blocks: string } | null = null

/** Marks that what this tab just copied was cut out of the diagram named. */
export function markCut(diagramId: string): void {
  const clipboard = copied === null ? null : readClipboard(copied.text)
  lastCut = clipboard === null ? null : { diagramId, blocks: clipboardText(clipboard) }
}

/**
 * Whether a paste brings the last cut back to the diagram it was made in, which may give its blocks their ids back.
 * The blocks are compared too, since another tab can have copied others with the same ids meanwhile. Uses up the mark.
 */
export function takeReturningCut(diagramId: string, clipboard: Clipboard): boolean {
  const cut = lastCut
  lastCut = null
  return cut !== null && cut.diagramId === diagramId && cut.blocks === clipboardText(clipboard)
}

/** A copy that is not a cut: whatever the mark said is forgotten. */
export function forgetCut(): void {
  lastCut = null
}
