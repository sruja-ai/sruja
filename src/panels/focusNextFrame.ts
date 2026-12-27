/**
 * Focuses the element `find` returns in the next frame, once a panel that is opening or closing has been drawn.
 * Does nothing when focus has moved to another element in the meantime, so a field the person has already
 * started typing in, or a dialog opened within the frame, keeps it.
 */
export function focusNextFrame(find: () => HTMLElement | null): void {
  const before = document.activeElement
  requestAnimationFrame(() => {
    const now = document.activeElement
    if (now === null || now === document.body || now === before) find()?.focus()
  })
}
