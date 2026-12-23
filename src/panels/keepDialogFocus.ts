/**
 * The ref of a part of a dialog that can go away while it has the focus. The focus then moves to the dialog, whose keys
 * would do nothing once the page itself had it. React runs the cleanup before it takes the part out.
 */
export function keepDialogFocus(part: HTMLElement | null): (() => void) | undefined {
  if (part === null) return undefined
  return () => {
    if (part.contains(document.activeElement)) part.closest<HTMLElement>('[role="dialog"]')?.focus()
  }
}
