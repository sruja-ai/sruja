import type { BlockShape } from './blockShapes.ts'
import type { Point } from './ops.ts'

const CORNER_WIDTH = 10
export const CYLINDER_RIM = 7

type Size = { w: number; h: number }
type Side = 'top' | 'right' | 'bottom' | 'left'
type Anchor = Point & { side: Side }
type Box = Point & Size & { shape?: BlockShape }

/** The outline and any interior line in local coordinates, on the same box as the node. */
export function outlineOf(shape: BlockShape, w: number, h: number): { path: string; detail?: string } {
  const { x, y } = outlineCorner(shape, { w, h })
  switch (shape) {
    case 'cylinder':
      return { path: `M0 ${y}A${x} ${y} 0 0 1 ${w} ${y}V${h - y}A${x} ${y} 0 0 1 0 ${h - y}Z`, detail: `M0 ${y}A${x} ${y} 0 0 0 ${w} ${y}` }
    case 'hexagon':
      return { path: `M${x} 0H${w - x}L${w} ${y} ${w - x} ${h}H${x}L0 ${y}Z` }
    case 'document':
      return { path: `M0 0H${w - x}L${w} ${y}V${h}H0Z`, detail: `M${w - x} 0V${y}H${w}` }
    default:
      return { path: `M${x} 0H${w - x}A${x} ${y} 0 0 1 ${w} ${y}V${h - y}A${x} ${y} 0 0 1 ${w - x} ${h}H${x}A${x} ${y} 0 0 1 0 ${h - y}V${y}A${x} ${y} 0 0 1 ${x} 0Z` }
  }
}

/** The depth and width of the part of a corner cut away by the outline. */
function outlineCorner(shape: BlockShape, { w, h }: Size): Point {
  return {
    x: shape === 'cylinder' ? w / 2 : Math.min(CORNER_WIDTH, w / 2),
    y: Math.min(shape === 'cylinder' ? CYLINDER_RIM : shape === 'card' || shape === 'document' ? CORNER_WIDTH : h / 2, h / 2),
  }
}

/** How far the outline lies in from a side at the given distance from the start of that side. */
export function outlineInsetAt(shape: BlockShape, box: Size, side: Side, at: number): number {
  const { x, y } = outlineCorner(shape, box)
  const across = side === 'top' || side === 'bottom'
  const length = across ? box.w : box.h
  const along = across ? x : y
  if (along === 0) return 0
  const depth = across ? y : x
  const edge = shape === 'document'
    ? side === 'top' ? length - at : side === 'right' ? at : along
    : Math.min(at, length - at)
  const fraction = Math.max(0, 1 - Math.max(0, edge) / along)
  if (shape === 'hexagon' || shape === 'document') return depth * fraction
  return depth * (1 - Math.sqrt(1 - fraction * fraction))
}

/** Moves an attachment onto the outline, along the edge's last segment when it is diagonal. */
export function attachToOutline<T extends Anchor>(box: Box, anchor: T, toward?: Point): T {
  const shape = box.shape
  if (!shape || shape === 'card') return anchor
  const across = anchor.side === 'top' || anchor.side === 'bottom'
  const axis = across ? 'y' : 'x'
  const lateral = across ? 'x' : 'y'
  const sign = anchor.side === 'top' || anchor.side === 'left' ? 1 : -1
  const at = anchor[lateral] - box[lateral]
  const inset = outlineInsetAt(shape, box, anchor.side, at)
  if (inset === 0) return anchor
  let depth = inset
  let shift = 0
  if (toward && toward[axis] !== anchor[axis]) {
    const slope = sign * (toward[lateral] - anchor[lateral]) / (toward[axis] - anchor[axis])
    const width = across ? box.w : box.h
    const corner = outlineCorner(shape, box)
    const limit = across ? corner.y : corner.x
    let high = Math.min(limit, slope > 0 ? (width - at) / slope : slope < 0 ? -at / slope : limit)
    if (high >= outlineInsetAt(shape, box, anchor.side, at + high * slope)) {
      let low = 0
      // Bound the error in both coordinates, even for a nearly tangential segment.
      const tolerance = 0.25 / Math.max(1, Math.abs(slope))
      for (let step = 0; high - low > tolerance && step < 32; step++) {
        const middle = (low + high) / 2
        if (middle < outlineInsetAt(shape, box, anchor.side, at + middle * slope)) low = middle
        else high = middle
      }
      depth = high
      shift = depth * slope
    }
  }
  return { ...anchor, [axis]: anchor[axis] + depth * sign, [lateral]: anchor[lateral] + shift }
}
