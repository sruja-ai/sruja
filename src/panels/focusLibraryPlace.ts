import type { LibraryPlace } from '../state/uiSheets.ts'

/**
 * Focuses the heading of `place` in the open Library and scrolls it to the top. The lists around it load later and would push
 * it away, so it is kept there until the person scrolls, clicks or presses a key. Returns a function that stops it.
 */
export function focusLibraryPlace(place: LibraryPlace): () => void {
  // Watching is drawn only once somebody is signed in. My links is always there.
  const target = () => document.getElementById(`library-${place}`)
  const heading = target() ?? document.getElementById('library-my-links')
  const list = heading?.closest('.library')
  if (!heading || !list) return () => {}
  heading.focus({ preventScroll: true })
  // Watching can arrive after the dialog. Follow it only while the user is still waiting.
  const resizes = new ResizeObserver(() => {
    const current = target() ?? heading
    if (current !== heading && document.activeElement === heading) current.focus({ preventScroll: true })
    current.scrollIntoView({ block: 'start' })
  })
  resizes.observe(list)
  if (heading.parentElement) resizes.observe(heading.parentElement)
  const events = ['wheel', 'touchmove', 'pointerdown', 'keydown'] as const
  const stop = () => {
    resizes.disconnect()
    for (const event of events) document.removeEventListener(event, stop, true)
  }
  for (const event of events) document.addEventListener(event, stop, { capture: true, passive: true })
  return stop
}
