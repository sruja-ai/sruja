/**
 * Puts the caret in the map's filter box, for the Ctrl/Cmd+K chord, when the box is on the page and
 * showing (the rail can be put away, or the Blocks tab taken instead). Says whether the box took
 * the focus, so the chord can open the search over the whole system instead.
 */
export function focusMapFilter(): boolean {
  const box = document.getElementById('map-filter')
  if (box === null || box.offsetParent === null) return false
  box.focus()
  return true
}
