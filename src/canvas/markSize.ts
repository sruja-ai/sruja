/*
 * How big the mark of another diagram is drawn, so that it can be told from the block at any zoom.
 */

import { BADGE, WORDS } from './routing.ts'
import type { BadgeReach } from './routing.ts'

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

/** How far in from the block's right edge the drawn mark's right edge sits at 100%. */
const MARK_IN = 12
/** The same, where the block is locked: the mark steps left of the lock chip, which keeps the corner. */
const MARK_IN_LOCKED = 40

/**
 * The wrapper's own right offset, in canvas units, that steps the drawn mark left of a question
 * badge that stands where the mark hangs, or `undefined` where none is in its way. The mark steps
 * so that its drawn right edge stands one badge's half-width and a word's step past the middle of
 * the badge that stands furthest right of those in the way — the room the badge takes, and the
 * step the connection's own words keep — so the mark and its room to press both clear the badge.
 * Where the block is locked, the step is also past the lock chip the mark already stands left of;
 * where the block is narrow, the mark is kept within it.
 */
export function markAsideOf(badges: readonly BadgeReach[], width: number, locked: boolean, scale: number): number | undefined {
  // The mark is drawn about its middle, so at its own scale its drawn span is MARK_SIZE by scale,
  // its right edge where the styles put it: MARK_IN from the block's right edge, MARK_IN_LOCKED
  // where it is locked. A badge stands in the mark's way when its reach meets the standing span.
  const at = locked ? MARK_IN_LOCKED : MARK_IN
  const halfBadge = BADGE.size / 2
  const middle = (badge: BadgeReach): number => (badge.left + badge.right) / 2
  const inTheWay = badges.filter((badge) => badge.right > at && badge.left < at + MARK_SIZE * scale)
  if (inTheWay.length === 0) return undefined
  // The drawn right edge steps half a badge and a word's step past the middle of the furthest
  // right of them.
  let drawnRight = Math.max(...inTheWay.map(middle)) + halfBadge + WORDS.fromBlock
  // The step is asked of every badge, not only those the standing span covered: where the span
  // the mark moves onto would cover another badge, the step is taken past that one too, until
  // the mark stands clear of them all (or the block runs out).
  for (;;) {
    const under = badges.find((badge) => badge.right > drawnRight && badge.left < drawnRight + MARK_SIZE * scale)
    if (under === undefined) break
    drawnRight = middle(under) + halfBadge + WORDS.fromBlock
  }
  // The mark is drawn about its middle, so the box sits scale−1 halves further out than its
  // drawn right edge; and the drawn span, wider than the box by scale−1 halves each way, is
  // kept within the block as well.
  return Math.min(drawnRight - MARK_SIZE / 2 + (MARK_SIZE / 2) * scale, width - MARK_SIZE / 2 - (MARK_SIZE / 2) * scale)
}
