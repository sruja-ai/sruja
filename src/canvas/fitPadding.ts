import type { FitViewOptions } from '@xyflow/react'

type Padding = FitViewOptions['padding']

function sides(value: Exclude<Padding, object | undefined>) {
  return { top: value, right: value, bottom: value, left: value }
}

/** Leave room for an overlay without reducing the existing padding. */
function reserve(padding: Padding, side: 'bottom' | 'right', pixels: number): Padding {
  if (padding === undefined || !pixels) return padding
  const box = typeof padding === 'object' ? padding : sides(padding)
  return pixels > (Number(box[side]) || 0) ? { ...box, [side]: pixels } : padding
}

export const roomAtTheFoot = (padding: Padding, pixels: number) => reserve(padding, 'bottom', pixels)
export const roomAtTheSide = (padding: Padding, pixels: number) => reserve(padding, 'right', pixels)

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
  if (padding === undefined) return padding
  const box = typeof padding === 'object' ? padding : sides(padding)
  const { top = 0, right = 0, bottom = 0, left = 0 } = box
  const x = size.w * ROOM_LIMIT / (+left + +right)
  const y = size.h * ROOM_LIMIT / (+top + +bottom)
  if (!(x < 1 || y < 1)) return padding
  return {
    left: x < 1 ? +left * x : left, right: x < 1 ? +right * x : right,
    top: y < 1 ? +top * y : top, bottom: y < 1 ? +bottom * y : bottom,
  }
}
