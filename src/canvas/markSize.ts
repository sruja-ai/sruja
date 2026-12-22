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

/** How much of the height or width of the block it stands on the drawn mark may take up. */
const SHARE_OF_BLOCK = 2 / 5

/**
 * `markScale`, kept within the block it stands on: however far out the canvas is zoomed, the
 * drawn mark is never more than a share of the block's height or width in canvas units across, so
 * it cannot swallow the small block it sits on. It is never drawn smaller than the canvas would,
 * so where the block is very small the mark simply stays its natural size.
 */
export function markScaleWithin(zoom: number, height: number, width: number): number {
  return Math.max(
    1,
    Math.min(markScale(zoom), (height * SHARE_OF_BLOCK) / MARK_SIZE, (width * SHARE_OF_BLOCK) / MARK_SIZE),
  )
}
