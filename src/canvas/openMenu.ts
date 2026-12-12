import type { ReactFlowInstance } from '@xyflow/react'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'

/** Opens the menu for what is selected, at the first thing selected, for those who use the keyboard. */
export function openContextMenuAtSelection(flow: ReactFlowInstance): void {
  const { selected, setContextMenu } = useUi.getState()
  const canvas = document.querySelector('.react-flow')?.getBoundingClientRect()
  // At the top-left corner of the first block selected, or in the middle of the canvas.
  const first = selected.nodes[0] ? useDiagram.getState().model.layout[selected.nodes[0]] : undefined
  const at = first
    ? flow.flowToScreenPosition({ x: first.x, y: first.y })
    : canvas
      ? { x: canvas.left + canvas.width / 2, y: canvas.top + canvas.height / 2 }
      : { x: 0, y: 0 }
  const target = selected.nodes.length > 0 ? 'node' : selected.edges.length > 0 ? 'edge' : 'pane'
  setContextMenu({ x: at.x, y: at.y, target })
}
