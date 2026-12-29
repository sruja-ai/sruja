import { Handle, Position, useConnection } from '@xyflow/react'
import { useState } from 'react'
import type { MouseEvent } from 'react'
import type { AnchorSide } from '../../model/types.ts'
import { useUi } from '../../state/ui.ts'

const UNSEEN = { opacity: 0, pointerEvents: 'none' } as const

const PORTS: readonly { side: AnchorSide; position: Position }[] = [
  { side: 'top', position: Position.Top },
  { side: 'right', position: Position.Right },
  { side: 'bottom', position: Position.Bottom },
  { side: 'left', position: Position.Left },
]

/**
 * The four dots on a block's sides that a link can be dragged from (top, right, bottom, left).
 * Letting go on empty canvas adds a block there, joined to this one; clicking a dot adds one
 * beside that side. Hidden while a link is being drawn, except the dot a touch started on.
 */
export function ConnectDot({ id }: { id: string }) {
  const drawing = useConnection((connection) => connection.inProgress)
  // A touch is only heard while the element it started on is in the page, so the dot under the finger stays there, unseen.
  const [touched, setTouched] = useState<AnchorSide | null>(null)
  if (drawing && touched === null) return null

  // A press on a dot that is not a drag starts no link (the canvas library waits for movement),
  // so the dot opens the search box itself. The new block lands beside this one, joined to it.
  const openQuickAdd = (event: MouseEvent<HTMLElement>, side: AnchorSide) => {
    // The block under the dot must not also take the click.
    event.stopPropagation()
    const rect = event.currentTarget.getBoundingClientRect()
    useUi.getState().setQuickAdd({ x: rect.right, y: rect.top, query: '', connectFrom: id, connectFromSide: side, askExisting: true })
  }

  return (
    <>
      {PORTS.map(({ side, position }) => {
        if (drawing && touched !== side) return null
        return (
          <Handle
            key={side}
            id={`src-${side}`}
            type="source"
            position={position}
            className={`block__connect block__connect--${side}`}
            style={drawing ? UNSEEN : undefined}
            isConnectableEnd={false}
            title="Drag to a block to join the two. Let go on empty canvas, or click, to add a block."
            onClick={(event) => openQuickAdd(event, side)}
            onDoubleClick={(event) => event.stopPropagation()}
            onTouchStart={() => setTouched(side)}
            onTouchEnd={() => setTouched(null)}
            onTouchCancel={() => setTouched(null)}
          />
        )
      })}
    </>
  )
}
