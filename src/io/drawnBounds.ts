import type { Route } from '../canvas/routing.ts'
import { boundsOf } from '../model/groups.ts'
import type { Rect } from '../model/groups.ts'

/** The least room between a line, or the words on it, and the edge of the picture. */
const LINE_CLEAR = 8

/**
 * Returns the room the drawing takes, before its margin: its blocks, and as much more as its lines and their words need where they
 * run outside them, as one that goes round a block does. A picture whose lines stay well inside the margin keeps its size.
 */
export function drawnBounds(blocks: readonly Rect[], routes: readonly Route[], margin: number): Rect | undefined {
  const drawn = boundsOf(blocks)
  const lines = boundsOf(routes.flatMap(({ points, label }) => [...points.map((point) => ({ ...point, w: 0, h: 0 })), ...(label ? [label] : [])]))
  if (!drawn || !lines) return drawn
  // Lines may use the margin, all but the last of it.
  const room = margin - LINE_CLEAR
  const x = Math.min(drawn.x, lines.x + room)
  const y = Math.min(drawn.y, lines.y + room)
  return { x, y, w: Math.max(drawn.x + drawn.w, lines.x + lines.w - room) - x, h: Math.max(drawn.y + drawn.h, lines.y + lines.h - room) - y }
}
