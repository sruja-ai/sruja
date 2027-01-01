import type { ReactFlowInstance } from '@xyflow/react'
import { useCallback, useState } from 'react'
import type { DragEvent } from 'react'
import { NOTE_TYPE } from '../model/notes.ts'
import { paletteEntry } from '../packs/resolve.ts'
import { startSizeOf } from '../model/blockText.ts'
import type { PackManifest } from '../packs/types.ts'
import { useDiagram } from '../state/store.ts'
import { editingLocked, viewOnlyChrome } from '../state/editingLock.ts'
import { useUi } from '../state/ui.ts'
import { groupUnder, landed } from './dropping.ts'
import type { DiagramFlowNode } from './toFlow.ts'

let snapGuidesMod: typeof import('./snapGuides.ts') | null = null
const loadSnapGuides = () => import('./snapGuides.ts').then((mod) => (snapGuidesMod = mod))

/**
 * What the drag of a block makes: where a block dragged on the canvas lands, what a block dragged in from the palette
 * becomes, and whether such a drag from outside is over the canvas just now.
 */
export function useCanvasDragHandlers(flow: ReactFlowInstance, packs: readonly PackManifest[]) {
  // Whether a block dragged in from the palette is over the canvas, so the canvas can say so.
  const [overCanvas, setOverCanvas] = useState(false)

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
    const ui = useUi.getState()
    if (!type || !paletteEntry(packs, type) || (editingLocked(ui) && !ui.quickAdd?.fromEmptyCanvas) || ui.recording || ui.presenting || ui.comparisonShown) return
    // Whole canvas units, so a dropped block sits on the same crisp coordinates as one that was dragged there.
    const at = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY })
    at.x = Math.round(at.x)
    at.y = Math.round(at.y)
    const draft = event.dataTransfer.getData('application/x-sruja-block-name')
    if (type !== NOTE_TYPE) {
      ui.setQuickAdd({
        x: event.clientX, y: event.clientY, placeAt: at, droppedType: type, sketch: true,
        query: draft,
        fromEmptyCanvas: ui.quickAdd?.fromEmptyCanvas,
      })
      return
    }
    if (viewOnlyChrome(ui)) ui.toggleViewOnly()
    // Notes already open for writing on the canvas.
    const size = startSizeOf(useDiagram.getState().model, packs, type)
    const id = useDiagram.getState().addBlock(type, { x: at.x - size.w / 2, y: at.y - size.h / 2 }, undefined, draft)
    useUi.getState().select({ nodes: [id] })
  }

  // A group lights up while the middle of a dragged block is over it, because that is the group
  // the block will land in. Alignment guides snap blocks to sibling edges/centres unless Alt is held.
  const onNodeDrag = useCallback((event: { altKey?: boolean }, _node: DiagramFlowNode, dragged: DiagramFlowNode[]) => {
    const diagram = useDiagram.getState()
    const ui = useUi.getState()
    ui.setGroupOver(groupUnder(diagram.model, dragged) ?? null)
    if (event.altKey || !snapGuidesMod) {
      if (ui.snapGuides.length > 0) ui.setSnapGuides([])
      if (!event.altKey) void loadSnapGuides()
      return
    }
    const snap = snapGuidesMod.snapDraggedNodes(diagram.model, dragged, flow.getZoom())
    ui.setSnapGuides(snap.guides)
    if (snap.dx !== 0 || snap.dy !== 0) {
      diagram.gestureMove(
        dragged.map((node) => ({
          id: node.id,
          x: Math.round(node.position.x + snap.dx),
          y: Math.round(node.position.y + snap.dy),
        })),
      )
    }
  }, [flow])

  // The drag ends with each dragged block put where it is, in the group it landed in. That is part
  // of the same undo step as the move.
  const onNodeDragStop = useCallback(
    (event: { altKey?: boolean }, _node: DiagramFlowNode, dragged: DiagramFlowNode[]) => {
      const diagram = useDiagram.getState()
      const ui = useUi.getState()
      const snap = event.altKey || !snapGuidesMod
        ? { dx: 0, dy: 0 }
        : snapGuidesMod.snapDraggedNodes(diagram.model, dragged, flow.getZoom())
      ui.setGroupOver(null)
      ui.setDragged([])
      ui.setSnapGuides([])
      for (const { id, at } of landed(diagram.model, dragged)) {
        diagram.gestureDrop(id, { x: Math.round(at.x + snap.dx), y: Math.round(at.y + snap.dy) }, ui.layersShown)
      }
      diagram.endGesture()
    },
    [flow],
  )

  // Which blocks are being dragged is kept for the layer bands, which leave those blocks out.
  const onNodeDragStart = useCallback((_event: unknown, _node: DiagramFlowNode, dragged: DiagramFlowNode[]) => {
    if (!snapGuidesMod) void loadSnapGuides()
    useDiagram.getState().beginGesture()
    useUi.getState().setDragged(dragged.map((node) => node.id))
  }, [])

  return { overCanvas, onDragOver, onDragLeave, onDrop, onNodeDrag, onNodeDragStop, onNodeDragStart }
}
