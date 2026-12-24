import { Position } from '@xyflow/react'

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
