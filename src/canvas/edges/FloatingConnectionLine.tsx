import type { InternalNode } from '@xyflow/react'
import { useConnection } from '@xyflow/react'
import { linkInProgress } from '../routing.ts'
import type { Box } from '../routing.ts'

/**
 * The line that follows the pointer while a link is being drawn. It leaves its block the way a
 * finished link does, so that what is drawn is what will be got.
 */
export function FloatingConnectionLine() {
  const { inProgress, fromNode, to } = useConnection()
  if (!inProgress || !fromNode || !to) return null

  return (
    <g className="link-line">
      <path d={linkInProgress(boxOf(fromNode), to)} />
      <circle cx={to.x} cy={to.y} r="4" />
    </g>
  )
}

/** Where the block is on the canvas, in flow units. */
function boxOf(node: InternalNode): Box {
  return { x: node.internals.positionAbsolute.x, y: node.internals.positionAbsolute.y, w: node.measured.width ?? 0, h: node.measured.height ?? 0 }
}
