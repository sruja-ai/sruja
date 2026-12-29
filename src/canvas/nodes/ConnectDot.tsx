import { Handle, Position, useConnection } from '@xyflow/react'
import { useState } from 'react'
import type { MouseEvent } from 'react'
import { useUi } from '../../state/ui.ts'

const UNSEEN = { opacity: 0, pointerEvents: 'none' } as const

/**
 * The dot a link is dragged from. Letting go on empty canvas adds a block there, joined to this one; clicking the dot
 * adds one beside this block. It is hidden while a link is being drawn, so it does not get in the way.
 */
export function ConnectDot({ id }: { id: string }) {
  const drawing = useConnection((connection) => connection.inProgress)
  // A touch is only heard while the element it started on is in the page, so the dot under the finger stays there, unseen.
  const [touched, setTouched] = useState(false)
  if (drawing && !touched) return null

  // A press on the dot that is not a drag starts no link (the canvas library waits for movement),
  // so the dot opens the search box itself. The new block lands beside this one, joined to it.
  const openQuickAdd = (event: MouseEvent<HTMLElement>) => {
    // The block under the dot must not also take the click.
    event.stopPropagation()
    const { right, top } = event.currentTarget.getBoundingClientRect()
    useUi.getState().setQuickAdd({ x: right, y: top, query: '', connectFrom: id, askExisting: true })
  }

  return (
    <Handle
      type="source"
      position={Position.Right}
      className="block__connect"
      style={drawing ? UNSEEN : undefined}
      isConnectableEnd={false}
      title="Drag to a block to join the two. Let go on empty canvas, or click, to add a block."
      onClick={openQuickAdd}
      onDoubleClick={(event) => event.stopPropagation()}
      onTouchStart={() => setTouched(true)}
      onTouchEnd={() => setTouched(false)}
      onTouchCancel={() => setTouched(false)}
    />
  )
}
