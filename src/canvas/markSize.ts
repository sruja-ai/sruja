/*
 * How big the mark of another diagram is drawn, so that it can be told from the block at any zoom.
 */

/** How wide the mark is, in canvas units, as the canvas draws it at 100%. */
export const MARK_SIZE = 20

/** How small it may look, in pixels on screen: below that, the mark inside it cannot be made out. */
const LEAST_SHOWN = 15

/**
 * How much the mark is drawn at, at a zoom: as it is from 75% up, where it already looks LEAST_SHOWN
 * pixels wide; below that, larger than the canvas would draw it, so that it never looks smaller.
 */
export function markScale(zoom: number): number {
  return Math.max(1, LEAST_SHOWN / (MARK_SIZE * zoom))
}
