import { useEffect, useState } from 'react'

/*
 * How wide the window is, for the layout: whether there is room for two panels beside the canvas.
 */

/** The window is narrow when the panels would leave too little of the canvas to draw on. The styles for a narrow window use the same width. */
const NARROW_WINDOW = '(max-width: 899px)'

function narrower(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(NARROW_WINDOW).matches
}

/** True while the window is too narrow for the blocks panel to show names beside the canvas. Follows the window as it changes. */
export function useNarrowWindow(): boolean {
  const [narrow, setNarrow] = useState(narrower)

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const query = window.matchMedia(NARROW_WINDOW)
    const onChange = () => setNarrow(query.matches)
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])

  return narrow
}
