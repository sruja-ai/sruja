import { useEffect, useState } from 'react'

/*
 * How wide the window is, for the layout: whether there is room for two panels beside the canvas.
 */

/** The window is narrow when the panels would leave too little of the canvas to draw on. The styles for a narrow window use the same width. */
const NARROW_WINDOW = '(max-width: 899px)'

/** Under this width both panels beside the canvas would leave too little of it to draw on, so a panel the person has said nothing about is put away. */
const NO_ROOM_FOR_PANELS = '(max-width: 1099px)'

function holds(query: string): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(query).matches
}

/** True if, as the window is now, there is no room for both panels beside the canvas. Asked once, where the answer is wanted at a moment and not followed. */
export function noRoomForPanels(): boolean {
  return holds(NO_ROOM_FOR_PANELS)
}

/** True while the window is as `query` says. Follows the window as it changes. */
function useWindowQuery(query: string): boolean {
  const [held, setHeld] = useState(() => holds(query))

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const asked = window.matchMedia(query)
    const onChange = () => setHeld(asked.matches)
    asked.addEventListener('change', onChange)
    return () => asked.removeEventListener('change', onChange)
  }, [query])

  return held
}

/** True while the window is too narrow for the blocks panel to show names beside the canvas. Follows the window as it changes. */
export function useNarrowWindow(): boolean {
  return useWindowQuery(NARROW_WINDOW)
}

/** True while the window is too narrow for both panels to stand beside the canvas unless the person asks for them. Follows the window as it changes. */
export function useNoRoomForPanels(): boolean {
  return useWindowQuery(NO_ROOM_FOR_PANELS)
}
