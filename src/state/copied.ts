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
