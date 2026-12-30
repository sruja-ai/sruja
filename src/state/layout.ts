import { useEffect, useState } from 'react'

/*
 * How wide the window is, for the layout: whether there is room for two panels beside the canvas.
 */

/** Under this width the app defaults to view-friendly mode (pan, zoom, review, play flows) so touch browsing does not drag blocks by mistake. */
const PHONE_WINDOW = '(max-width: 599px)'

/** The window is narrow when the panels would leave too little of the canvas to draw on. The styles for a narrow window use the same width. */
const NARROW_WINDOW = '(max-width: 899px)'

/** Under this width both panels beside the canvas would leave too little of it to draw on, so a panel the person has said nothing about is put away. */
const NO_ROOM_FOR_PANELS = '(max-width: 1099px)'

/** Under this width the names of blocks beside the diagram and the review panel would leave too little of the canvas, so the blocks panel is a rail of icons while the review is open. */
const TIGHT_WINDOW = '(max-width: 1440px)'

/** How the blocks panel shows its blocks: with their names, or as icons only. */
export type PaletteLook = 'names' | 'icons'

/**
 * Whether the blocks panel shows the names of its blocks or only their icons, from the window and from what the person has set.
 * The panel the person set to icons is a rail whatever the window — except on the map, where the
 * rail's own button asks for the whole tree, over the narrow rail's ask and over the compact
 * setting alike. In one too narrow for two panels the panel is put away until the person asks for
 * it, and opened it shows the names and the search, so that a block can be found there without
 * knowing the icons; the rail there is for the visit alone, and does not follow the person to a
 * wider window. In one 1440 wide or narrower the names beside the diagram and the review panel
 * leave too little of the canvas, so the panel is a rail while the review is open, unless the
 * person has asked for the names there.
 */
export function paletteLooks(
  at: { narrow: boolean; tight: boolean },
  set: { compact: boolean; namesByHand: boolean; panelOpen: boolean; mapByHand?: boolean; narrowRail?: boolean },
): PaletteLook {
  if (at.narrow) return (set.narrowRail || set.compact) && !set.mapByHand ? 'icons' : 'names'
  if (set.compact) return 'icons'
  return at.tight && set.panelOpen && !set.namesByHand ? 'icons' : 'names'
}

function holds(query: string): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches
}

/** True if, as the window is now, it is phone-sized (under 600 wide). Asked once, where the answer is wanted at a moment and not followed. */
export function phoneWindow(): boolean {
  return holds(PHONE_WINDOW)
}

/** True if, as the window is now, the review panel opens over the canvas instead of beside it (under 900 wide). Asked once, where the answer is wanted at a moment and not followed. */
export function narrowWindow(): boolean {
  return holds(NARROW_WINDOW)
}

/** True if, as the window is now, there is no room for both panels beside the canvas. Asked once, where the answer is wanted at a moment and not followed. */
export function noRoomForPanels(): boolean {
  return holds(NO_ROOM_FOR_PANELS)
}

/** True while the window is as `query` says. Follows the window as it changes. */
function useWindowQuery(query: string): boolean {
  const [held, setHeld] = useState(() => holds(query))

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const asked = window.matchMedia(query)
    const onChange = () => setHeld(asked.matches)
    asked.addEventListener('change', onChange)
    return () => asked.removeEventListener('change', onChange)
  }, [query])

  return held
}

/** True while the window is phone-sized (under 600 wide). Follows the window as it changes. */
export function usePhoneWindow(): boolean {
  return useWindowQuery(PHONE_WINDOW)
}

/** True while the window is too narrow for the blocks panel to show names beside the canvas. Follows the window as it changes. */
export function useNarrowWindow(): boolean {
  return useWindowQuery(NARROW_WINDOW)
}

/** True while the window is too narrow for both panels to stand beside the canvas unless the person asks for them. Follows the window as it changes. */
export function useNoRoomForPanels(): boolean {
  return useWindowQuery(NO_ROOM_FOR_PANELS)
}

/** True while the window is 1440 wide or narrower, where the blocks panel has no room for names beside the diagram and the review. Follows the window as it changes. */
export function useTightWindow(): boolean {
  return useWindowQuery(TIGHT_WINDOW)
}

// Reserve room for a long diagram name plus Share, Review and the account menu.
export function useRoomForAssistant(): boolean {
  return useWindowQuery('(min-width: 1600px)')
}

/** True when the system forces its own colours or asks for more contrast. */
export function useHighContrast(): boolean {
  return useWindowQuery('(forced-colors: active), (prefers-contrast: more)')
}

// Short touch screens also lose the example under the review when held sideways.
// Keep the editing mode and panel preferences independent of this choice.
const LANDSCAPE_REVIEW = '(max-width: 899px) and (max-height: 499px) and (orientation: landscape) and (any-pointer: coarse)'

export function compactReviewWindow(): boolean {
  return phoneWindow() || holds(LANDSCAPE_REVIEW)
}

export function useLandscapeReview() {
  return useWindowQuery(LANDSCAPE_REVIEW)
}

export function useCompactReviewWindow(): boolean {
  const phone = usePhoneWindow()
  const landscape = useLandscapeReview()
  return phone || landscape
}
