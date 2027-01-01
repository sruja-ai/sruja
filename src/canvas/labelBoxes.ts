/*
 * The rectangles that names are written in at low zoom, and how they overlap. Nothing here reads
 * the page: the boxes come from it and go back to zoomDetail.ts, which decides what to do with them.
 */

/** Screen or canvas rectangle used for low-zoom overlap checks. */
export type LabelBox = { x: number; y: number; w: number; h: number }

/** True if `a` and `b` share any point, counting the `pad` around `b` as part of it. */
export function boxesOverlap(a: LabelBox, b: LabelBox, pad = 0): boolean {
  return !(
    a.x + a.w + pad <= b.x ||
    b.x + b.w + pad <= a.x ||
    a.y + a.h + pad <= b.y ||
    b.y + b.h + pad <= a.y
  )
}

/** True if `outer` holds all of `inner`. */
export function boxHolds(outer: LabelBox, inner: LabelBox): boolean {
  return inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h
}

/**
 * True if `rect` covers part of the edge of one of `boxes`: it overlaps that box without lying
 * wholly inside it, as a name floating over the bottom of the group above it does.
 */
export function crossesBoxEdge(rect: LabelBox, boxes: readonly LabelBox[]): boolean {
  return boxes.some((box) => boxesOverlap(rect, box) && !boxHolds(box, rect))
}
