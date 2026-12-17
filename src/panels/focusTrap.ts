/**
 * Where the keys may travel inside a card over a dimmed page, and where the Tab is to land next.
 * The order is the browser's own: what stands first in the card is reached first. What is held
 * disabled, marked out of the order, inert — by itself or through what holds it — or not on show at
 * all is left out, since none of them can take the focus, and naming one of them as the next stop
 * would put the keys nowhere and let them out of the card.
 */

/** What the keys may reach, as the browser names it. */
const TABBABLE = 'a[href], button, input, select, textarea, [tabindex]'

/** What is on the way of the keys, in the order they reach it, inside what was handed in. */
export function tabbablesIn(card: Element | null): HTMLElement[] {
  if (card === null) return []
  return Array.from(card.querySelectorAll<HTMLElement>(TABBABLE)).filter((one) => {
    if (one.getAttribute('tabindex') === '-1') return false
    if ((one as HTMLButtonElement).disabled === true) return false
    if (one.inert) return false
    if (one.closest('[inert]') !== null) return false
    if (one.getClientRects().length === 0) return false
    return window.getComputedStyle(one).visibility !== 'hidden'
  })
}

/**
 * The stop the Tab is to land on: the next in the order, past either end coming round the other
 * way, and from the card itself — or from wherever the order does not reach — into its nearest end.
 * Nothing when the card holds no stop at all, for the keys to stay where they are.
 */
export function whereTabGoes(stops: readonly HTMLElement[], goingBack: boolean, active: Element | null): HTMLElement | null {
  const first = stops[0]
  const last = stops.at(-1)
  if (first === undefined || last === undefined) return null
  const at = active === null ? -1 : stops.indexOf(active as HTMLElement)
  if (at === -1) return goingBack ? last : first
  const next = goingBack ? at - 1 : at + 1
  return stops[(next + stops.length) % stops.length]!
}
