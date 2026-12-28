import type { ReactFlowInstance } from '@xyflow/react'
import { useCallback, useState } from 'react'
import type { DragEvent } from 'react'
import { startSizeOf } from '../model/blockText.ts'
import type { PackManifest } from '../packs/types.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { showAdded } from './focus.ts'
import { groupUnder, landed } from './dropping.ts'
import type { DiagramFlowNode } from './toFlow.ts'

/**
 * What the drag of a block makes: where a block dragged on the canvas lands, what a block dragged in from the palette
 * becomes, and whether such a drag from outside is over the canvas just now.
 */
export function useCanvasDragHandlers(flow: ReactFlowInstance, packs: readonly PackManifest[]) {
  // Whether a block dragged in from the palette is over the canvas, so the canvas can say so.
  const [overCanvas, setOverCanvas] = useState(false)

  const [placedFirst, setPlacedFirst] = useState(false)

  const onDragOver = (event: DragEvent) => {
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    setOverCanvas(true)
  }

  const onDragLeave = (event: DragEvent) => {
    const leftFor = event.relatedTarget instanceof Node ? event.relatedTarget : null
    if (!event.currentTarget.contains(leftFor)) setOverCanvas(false)
  }

  const onDrop = (event: DragEvent) => {
    event.preventDefault()
    setOverCanvas(false)
    useUi.getState().setDragging(null)
    const type = event.dataTransfer.getData('application/reactflow')
    if (!type) return
    // Whole canvas units, so a dropped block sits on the same crisp coordinates as one that was dragged there.
    const at = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY })
    at.x = Math.round(at.x)
    at.y = Math.round(at.y)
    // Centred where it was let go, in whatever size that kind of block starts at.
    const { model } = useDiagram.getState()
    const size = startSizeOf(model, packs, type)
    if (!model.nodes.length) {
      // A palette drop chooses the camera as well as the position. Opening Properties
      // must not centre the first block under a different point on the canvas.
      setPlacedFirst(true)
      useUi.getState().setViewFollows(false)
    }
    const id = useDiagram.getState().addBlock(type, { x: at.x - size.w / 2, y: at.y - size.h / 2 })
    useUi.getState().select({ nodes: [id] })
    if (!model.nodes.length) {
      // The inspector can shrink the usable canvas. Pan only if it covers the new block.
      const drawing = useDiagram.getState().model
      requestAnimationFrame(() => {
        if (useDiagram.getState().model === drawing) showAdded(flow, id)
      })
    }
  }

  // A group lights up while the middle of a dragged block is over it, because that is the group
  // the block will land in.
  const onNodeDrag = useCallback((_event: unknown, _node: DiagramFlowNode, dragged: DiagramFlowNode[]) => {
    useUi.getState().setGroupOver(groupUnder(useDiagram.getState().model, dragged) ?? null)
  }, [])

  // The drag ends with each dragged block put where it is, in the group it landed in. That is part
  // of the same undo step as the move.
  const onNodeDragStop = useCallback(
    (_event: unknown, _node: DiagramFlowNode, dragged: DiagramFlowNode[]) => {
      const diagram = useDiagram.getState()
      const ui = useUi.getState()
      ui.setGroupOver(null)
      ui.setDragged([])
      for (const { id, at } of landed(diagram.model, dragged)) diagram.gestureDrop(id, at, ui.layersShown)
      diagram.endGesture()
    },
    [],
  )

  // Which blocks are being dragged is kept for the layer bands, which leave those blocks out.
  const onNodeDragStart = useCallback((_event: unknown, _node: DiagramFlowNode, dragged: DiagramFlowNode[]) => {
    useDiagram.getState().beginGesture()
    useUi.getState().setDragged(dragged.map((node) => node.id))
  }, [])

  return { placedFirst, overCanvas, onDragOver, onDragLeave, onDrop, onNodeDrag, onNodeDragStop, onNodeDragStart }
}
