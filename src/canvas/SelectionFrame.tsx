import { useViewport } from '@xyflow/react'
import { boundsOf, rectOf } from '../model/groups.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'

/** How far the frame stands outside the blocks it holds, on the screen. */
const STANDOFF = 6

/** One dotted frame around several selected blocks, so they read as one group of things to move together. */
export function SelectionFrame() {
  const selected = useUi((state) => state.selected.nodes)
  const model = useDiagram((state) => state.model)
  const { x, y, zoom } = useViewport()

  if (selected.length < 2) return null
  const bounds = boundsOf(selected.flatMap((id) => (model.nodes.some((node) => node.id === id) ? [rectOf(model, id)] : [])))
  if (!bounds) return null

  return (
    <div
      className="selection-frame"
      aria-hidden="true"
      style={{
        left: x + bounds.x * zoom - STANDOFF,
        top: y + bounds.y * zoom - STANDOFF,
        width: bounds.w * zoom + STANDOFF * 2,
        height: bounds.h * zoom + STANDOFF * 2,
      }}
    />
  )
}
