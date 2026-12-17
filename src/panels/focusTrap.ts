const CONTROLS = 'a[href], button, input, select, textarea, [tabindex], [contenteditable], details > summary:first-of-type'

function tabOrder(element: HTMLElement): number {
  return element.tabIndex > 0 ? element.tabIndex : Infinity
}

/** A named radio group has one Tab stop. Arrow keys move within it. */
function radioStop(element: HTMLElement, controls: HTMLElement[], backwards: boolean): boolean {
  if (!(element instanceof HTMLInputElement) || element.type !== 'radio' || !element.name) return true
  const group = controls.filter((other): other is HTMLInputElement =>
    other instanceof HTMLInputElement && other.type === 'radio' && other.name === element.name && other.form === element.form,
  )
  const selected = group.find((radio) => radio.checked)
  return element === (selected ?? group.at(backwards ? -1 : 0))
}

/** Recompute sequential focus order because dialog controls can change between key presses. */
export function tabbablesIn(card: Element, backwards: boolean): HTMLElement[] {
  const controls = Array.from(card.querySelectorAll<HTMLElement>(CONTROLS)).filter((element) => {
    if (element.matches(':disabled') || element.closest('[inert]')) return false
    if (element.tabIndex < 0 && (element.hasAttribute('tabindex') || !element.isContentEditable)) return false
    return element.getClientRects().length > 0 && getComputedStyle(element).visibility === 'visible'
  })
  // Positive tabindex values come first. Equal priorities retain DOM order.
  controls.sort((a, b) => tabOrder(a) - tabOrder(b))
  return controls.filter((element) => radioStop(element, controls, backwards))
}

/** From the card or a removed stop, enter the order at the appropriate end. */
export function whereTabGoes(stops: readonly HTMLElement[], backwards: boolean, active: Element | null): HTMLElement | null {
  const at = stops.findIndex((element) => element === active)
  if (backwards) return stops.at(at <= 0 ? -1 : at - 1) ?? null
  return stops[at + 1] ?? stops[0] ?? null
}
