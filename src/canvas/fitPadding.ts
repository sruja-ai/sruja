import type { FitViewOptions } from '@xyflow/react'

/**
 * The padding of a fit, with at least `stand` left along the bottom, when that is more than is
 * left already. Every other side is as given.
 */
export function roomAtTheFoot(padding: FitViewOptions['padding'], stand: number): FitViewOptions['padding'] {
  if (padding === undefined || stand === 0) return padding
  if (typeof padding !== 'object') return stand > Number(padding) ? { top: padding, right: padding, bottom: stand, left: padding } : padding
  const bottom = Number(padding.bottom ?? 0) || 0
  return stand > bottom ? { ...padding, bottom: stand } : padding
}

/**
 * The padding of a fit, with at least `stand` left along the right, when that is more than is left
 * already. Every other side is as given.
 */
export function roomAtTheSide(padding: FitViewOptions['padding'], stand: number): FitViewOptions['padding'] {
  if (padding === undefined || stand === 0) return padding
  if (typeof padding !== 'object') return stand > Number(padding) ? { top: padding, right: stand, bottom: padding, left: padding } : padding
  const right = Number(padding.right ?? 0) || 0
  return stand > right ? { ...padding, right: stand } : padding
}

/**
 * Trims the large desktop margins on a phone-sized window so a fitted diagram fills the width instead of shrinking behind
 * 160px of side padding. Keeps room at the top for the play button and at the bottom for the controls.
 */
export function roomForWindow(padding: FitViewOptions['padding'], phone: boolean): FitViewOptions['padding'] {
  if (!phone || typeof padding !== 'number') return padding
  return { top: Math.min(padding, 56), right: Math.min(padding, 16), bottom: Math.min(padding, 24), left: Math.min(padding, 16) }
}

// Reserve at least a quarter of each axis for the diagram on short canvases.
const ROOM_LIMIT = 0.75

/** Scale opposing pixel margins together. React Flow resolves percentage values separately. */
export function roomTrimmedTo(padding: FitViewOptions['padding'], size: { w: number; h: number }): FitViewOptions['padding'] {
  if (padding === undefined || typeof padding === 'string') return padding
  const { top = 0, right = 0, bottom = 0, left = 0 } = typeof padding === 'number'
    ? { top: padding, right: padding, bottom: padding, left: padding }
    : padding
  if (typeof top !== 'number' || typeof right !== 'number' || typeof bottom !== 'number' || typeof left !== 'number') return padding
  const limitMargins = (near: number, far: number, across: number): [number, number] => {
    const pair = near + far
    const most = across * ROOM_LIMIT
    return pair <= most ? [near, far] : [(near * most) / pair, (far * most) / pair]
  }
  const [trimmedTop, trimmedBottom] = limitMargins(top, bottom, size.h)
  const [trimmedLeft, trimmedRight] = limitMargins(left, right, size.w)
  if (trimmedTop === top && trimmedBottom === bottom && trimmedLeft === left && trimmedRight === right) return padding
  return { top: trimmedTop, right: trimmedRight, bottom: trimmedBottom, left: trimmedLeft }
}
