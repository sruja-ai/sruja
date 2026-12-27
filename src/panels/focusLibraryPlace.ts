import type { LibraryPlace } from '../state/uiSheets.ts'

/**
 * Focuses the heading of `place` in the open Library and scrolls it to the top. The lists around it load later and would push
 * it away, so it is kept there until the person scrolls, clicks or presses a key. Returns a function that stops it.
 */
export function focusLibraryPlace(place: LibraryPlace): () => void {
  // Watching is drawn only once somebody is signed in. My links is always there.
  const heading = document.getElementById(`library-${place}`) ?? document.getElementById('library-my-links')
  const list = heading?.closest('.library')
  if (!heading || !list) return () => {}
  heading.focus({ preventScroll: true })
  // Runs once when it starts watching, and again after each change of height.
  const resizes = new ResizeObserver(() => heading.scrollIntoView({ block: 'start' }))
  resizes.observe(list)
  const events = ['wheel', 'touchmove', 'pointerdown', 'keydown'] as const
  const stop = () => {
    resizes.disconnect()
    for (const event of events) document.removeEventListener(event, stop, true)
  }
  for (const event of events) document.addEventListener(event, stop, { capture: true, passive: true })
  return stop
}
