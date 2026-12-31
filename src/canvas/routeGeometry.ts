import { Position } from '@xyflow/react'
import type { BlockShape } from '../model/blockShapes.ts'
import type { Rect } from '../model/groups.ts'
import type { Point } from '../model/ops.ts'

/** The least room kept between two connections: where they leave a block, and where they run side by side. */
export const LINK_GAP = 24

/** How close to the corner of a block a connection may attach. */
export const CORNER = 12

/** How far a connection runs straight out of a block before it turns. */
export const STUB = 28

/** A rectangle on the canvas, such as a block's position and size. */
export type Box = { x: number; y: number; w: number; h: number }

/** A block, a note or a group as the connections see it: where it sits on the canvas. */
export type Shape = Box & { id: string; group?: boolean; note?: boolean; shape?: BlockShape; counted?: boolean; unproven?: boolean; untyped?: boolean }

/** A point on the edge of a block, and the side of the block it is on. */
export type Anchor = Point & { side: Position }

export const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value))

export const sideways = (side: Position): boolean => side === Position.Left || side === Position.Right

/** Returns the side across from this one. */
export function opposite(side: Position): Position {
  switch (side) {
    case Position.Left:
      return Position.Right
    case Position.Right:
      return Position.Left
    case Position.Top:
      return Position.Bottom
    case Position.Bottom:
      return Position.Top
  }
}

/** The point on one side of a block where it meets another block. */
export function anchorOn(shape: Box, side: Position, other: Box): Anchor {
  return sideways(side)
    ? { x: side === Position.Left ? shape.x : shape.x + shape.w, y: meeting(shape.y, shape.h, other.y, other.h), side }
    : { x: meeting(shape.x, shape.w, other.x, other.w), y: side === Position.Top ? shape.y : shape.y + shape.h, side }
}

/**
 * Where along their facing edges two blocks meet. When the edges lie across each other, it is one
 * point for both, a little in from where they overlap, so that the line between them is straight.
 * Otherwise it is the point of this edge nearest the middle of the other.
 */
function meeting(from: number, length: number, otherFrom: number, otherLength: number): number {
  const low = Math.max(from, otherFrom) + CORNER
  const high = Math.min(from + length, otherFrom + otherLength) - CORNER
  if (low <= high) return clamp((from + otherFrom + (length + otherLength) / 2) / 2, low, high)
  return clamp(otherFrom + otherLength / 2, from + CORNER, from + length - CORNER)
}

/** A point on a line that runs the `along` way: `first` of the way along it, and `second` of the way across. */
export function spot(along: 'x' | 'y', first: number, second: number): Point {
  return along === 'x' ? { x: first, y: second } : { x: second, y: first }
}

/** The straight pieces of a line, from its start to its end. */
export function pieces(points: readonly Point[]): [from: Point, to: Point][] {
  return points.slice(1).map((to, index) => [points[index]!, to])
}

/** A straight piece of a line as a rectangle with no width or no height, so that words can keep clear of it. */
export function thin(from: Point, to: Point): Rect {
  return { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), w: Math.abs(to.x - from.x), h: Math.abs(to.y - from.y) }
}

/** True when a box comes within `by` of any of the rectangles. */
export function touching(box: Rect, others: readonly Rect[], by: number): boolean {
  return others.some((other) => box.x < other.x + other.w + by && other.x < box.x + box.w + by && box.y < other.y + other.h + by && other.y < box.y + box.h + by)
}
