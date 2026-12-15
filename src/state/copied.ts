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

/** The diagram a cut was made in, until something else is copied or a paste uses it. */
let cutFrom: string | null = null

/** Marks that the blocks just copied were cut out of the diagram named. */
export function markCut(diagramId: string): void {
  cutFrom = diagramId
}

/** Says the cut's diagram, and uses the mark up: a paste is a cut's one way back. */
export function cutFromDiagram(): string | null {
  const was = cutFrom
  cutFrom = null
  return was
}

/** A copy that is not a cut: whatever the mark said is forgotten. */
export function forgetCut(): void {
  cutFrom = null
}
