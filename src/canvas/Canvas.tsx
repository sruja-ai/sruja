import { Background, BackgroundVariant, Controls, MiniMap, ReactFlow, useNodesInitialized, useReactFlow } from '@xyflow/react'
import type { Viewport } from '@xyflow/react'
import { useCallback, useEffect, useMemo, useRef } from 'react'
import '@xyflow/react/style.css'
import './nodes.css'
import './tools.css'
import './present.css'
import { EmptyCanvas } from './EmptyCanvas.tsx'
import { useDiagrams } from '../state/diagrams.ts'
import { cameraTime, stepPresentation } from '../state/playback.ts'
import { followFromOpening, keepWhole, lookAtBlocks, putViewBack, showBlock, START_VIEW, ZOOM_LIMITS } from './focus.ts'
import { focusBlock } from './focusedItem.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { FloatingConnectionLine } from './edges/FloatingConnectionLine.tsx'
import { FlowEdge } from './edges/FlowEdge.tsx'
import { BlockNode } from './nodes/BlockNode.tsx'
import { GroupNode } from './nodes/GroupNode.tsx'
import { NoteNode } from './nodes/NoteNode.tsx'
import { RemoveDialog } from '../panels/RemoveDialog.tsx'
import { DeleteDialog } from '../panels/DeleteDialog.tsx'
import { requestRemoval } from './remove.ts'
import { LayerBands } from './LayerBands.tsx'
import { LegendPanel } from './LegendPanel.tsx'
import { ContextMenu } from './ContextMenu.tsx'
import { QuickAdd } from './QuickAdd.tsx'
import { QuestionTip } from './QuestionTip.tsx'
import { ZoomReadout } from './ZoomReadout.tsx'
import { SelectionBar } from './SelectionBar.tsx'
import { ToolHint } from './ToolHint.tsx'
import { SelectionFrame } from './SelectionFrame.tsx'
import { LinkWordsCut } from './LinkWordsCut.tsx'
import { ComparisonBanner } from './ComparisonBanner.tsx'
import { RecordingBanner } from './RecordingBanner.tsx'
import { PlayButton } from './PlayButton.tsx'
import { BlocksButton } from './BlocksButton.tsx'
import { useCanvasChangeHandlers } from './useCanvasChangeHandlers.ts'
import { useCanvasClicks } from './useCanvasClicks.ts'
import { useCanvasDragHandlers } from './useCanvasDragHandlers.ts'
import { useLinkDragHandlers } from './useLinkDragHandlers.ts'
import { useDrawnDiagram } from './useDrawnDiagram.ts'
import { useFitOptions } from './useFitOptions.ts'
import { useKeptView } from './useKeptView.ts'
import { usePresentationCamera } from './usePresentationCamera.ts'
import { useShowRequest } from './useShowRequest.ts'
import { useSelectionPrune } from './useSelectionPrune.ts'
import { LinkWords } from './edges/linkWords.ts'
import { LINK_WORDS } from './routing.ts'
import { selectionAnnouncement } from './toFlow.ts'
import type { DiagramFlowNode, LinkFlowEdge } from './toFlow.ts'

/** The view goes on showing the whole diagram as the canvas changes size, from a fit of it: here from the canvas's own Fit View button. */
function followWhole(): void {
  useUi.getState().setViewFollows(true)
}

/** The view stops following the whole diagram, having been moved by hand. */
function leaveWhole(): void {
  useUi.getState().setViewFollows(false)
}

const nodeTypes = { block: BlockNode, group: GroupNode, note: NoteNode }
const edgeTypes = { flow: FlowEdge }

export type CanvasProps = {
  /** Where the view was left last time, if it was saved. */
  viewport: Viewport | null
  onViewportChange: (viewport: Viewport) => void
}

/** The drawing surface. React Flow draws it; the diagram store is the only source of truth. */
export function Canvas({ viewport, onViewportChange }: CanvasProps) {
  return (
    <CanvasSurface defaultViewport={viewport ?? START_VIEW} wasSaved={viewport !== null} onViewportChange={onViewportChange} />
  )
}

type SurfaceProps = { defaultViewport: Viewport; wasSaved: boolean; onViewportChange: (viewport: Viewport) => void }

function CanvasSurface({ defaultViewport, wasSaved, onViewportChange }: SurfaceProps) {
  const model = useDiagram((state) => state.model)
  const packs = useDiagram((state) => state.packs)
  const draggingType = useUi((state) => state.dragging)
  const tool = useUi((state) => state.tool)
  const focusRequest = useUi((state) => state.focusRequest)
  const nodesInitialized = useNodesInitialized()
  const recording = useUi((state) => state.recording)
  const viewOnly = useUi((state) => state.viewOnly)
  const presenting = useUi((state) => state.presenting)
  const legendShown = useUi((state) => state.legendShown)
  const miniMapShown = useUi((state) => state.miniMapShown)
  const flow = useReactFlow()
  const surface = useRef<HTMLDivElement>(null)

  const { nodes, edges, words, cutAround, blockColours, comparisonShown, comparison } = useDrawnDiagram()
  const announcement = useMemo(() => selectionAnnouncement(nodes, edges), [nodes, edges])
  useSelectionPrune(model)
  usePresentationCamera(flow)
  const { onNodesChange, onEdgesChange } = useCanvasChangeHandlers()
  const { openMenu, onNodeClick, onEdgeClick } = useCanvasClicks()
  const { onConnect, isValidConnection, onConnectEnd } = useLinkDragHandlers(flow)
  const { overCanvas, onDragOver, onDragLeave, onDrop, onNodeDrag, onNodeDragStop, onNodeDragStart } = useCanvasDragHandlers(flow, packs)
  const { initialFitOptions, fitButtonOptions } = useFitOptions(presenting)

  useShowRequest(flow)

  // A block chosen from search or "Appears in" waits until the diagram's blocks are drawn and
  // measured before moving the view to it.
  useEffect(() => {
    if (!focusRequest || !nodesInitialized) return
    const frame = requestAnimationFrame(() => {
      const current = useUi.getState().focusRequest
      if (!current || current.diagramId !== useDiagrams.getState().id) return
      if (!flow.getNode(current.blockId)) return
      useUi.getState().setFocusRequest(null)
      if (current.look) lookAtBlocks(flow, current.look)
      else showBlock(flow, current.blockId, cameraTime(250))
      if (current.takesFocus) focusBlock(current.blockId)
    })
    return () => cancelAnimationFrame(frame)
  }, [focusRequest, nodesInitialized, flow])

  // React Flow clamps the initial viewport to the manual zoom range. Restore smaller saved fits before checking visibility.
  const opening = useRef({ flow, saved: wasSaved ? defaultViewport : null, ids: model.nodes.map((node) => node.id) })
  useEffect(() => {
    const { flow, saved, ids } = opening.current
    if (saved && saved.zoom < ZOOM_LIMITS.min) void flow.setViewport(saved)
    followFromOpening(flow, ids, saved !== null)
  }, [])

  // The canvas changes size when a panel opens or closes, or the window is made wider or narrower. Where the whole diagram was on
  // show, and the view has not been moved by hand since it was fitted, it is fitted again in the canvas as it is sized now, so none
  // of it goes off screen. What the view was fitted to is the size before the change, which is remembered here. While presenting
  // the camera belongs to the talk.
  useEffect(() => {
    const canvas = surface.current
    if (!canvas || typeof ResizeObserver === 'undefined') return
    const seen = { w: canvas.clientWidth, h: canvas.clientHeight }
    const observer = new ResizeObserver(() => {
      const before = { ...seen }
      seen.w = canvas.clientWidth
      seen.h = canvas.clientHeight
      if (before.w === seen.w && before.h === seen.h) return
      if (!useUi.getState().viewFollows || useUi.getState().presenting) return
      keepWhole(flow, before, cameraTime(250))
    })
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [flow])

  // The zoom of the canvas is told to the canvas itself, as a number the styles can divide by: what is drawn on the canvas is
  // drawn at its zoom, and where a finger is the pointer a badge or a dot is made a finger's size on the screen whatever it is.
  // It is told as the view moves (below) and once at the start, for a view that was saved.
  useEffect(() => {
    surface.current?.style.setProperty('--zoom', flow.getZoom().toFixed(4))
  }, [flow])

  const { moving, onMoveEnd } = useKeptView(leaveWhole, onViewportChange)

  /**
   * The view as it changes, by a drag as by a zoom: remembered for the diagram, and its zoom told to the canvas
   * without the canvas being drawn again for it. It is the canvas library's own `onViewportChange` that calls here.
   */
  const onViewChange = useCallback(
    (next: Viewport) => {
      moving(next)
      surface.current?.style.setProperty('--zoom', next.zoom.toFixed(4))
    },
    [moving],
  )

  // When a talk ends the diagram's view is put back: whole, where it went on showing the whole diagram, and as it was left where it had
  // been moved by hand. The talk kept nothing of where its camera went (`onMoveEnd`), so both are as they were before it began.
  const wasTalking = useRef(presenting !== null)
  useEffect(() => {
    const talking = presenting !== null
    if (wasTalking.current && !talking) putViewBack(flow, useDiagrams.getState().viewport, useUi.getState().viewFollows)
    wasTalking.current = talking
  }, [presenting, flow])

  // The Delete key goes through here. The diagram store does the removing, and the canvas follows it,
  // so this only says what is selected. What the canvas library hands over is not used: it adds
  // whatever is inside a selected group, and whether that goes too is what is then asked.
  const onBeforeDelete = useCallback(async () => {
    const { selected } = useUi.getState()
    requestRemoval(selected.nodes, selected.edges)
    return false
  }, [])

  return (
    <div
      ref={surface}
      className={`canvas${overCanvas && draggingType ? ' is-dropping' : ''}${tool !== 'select' ? ` canvas--${tool}` : ''}${recording ? ' canvas--recording' : ''}${viewOnly && !presenting ? ' canvas--viewing' : ''}${presenting ? ' canvas--presenting' : ''}`}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <div className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>
      <LinkWords.Provider value={words.length > 0 ? LINK_WORDS : null}>
        <ReactFlow<DiagramFlowNode, LinkFlowEdge>
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          defaultViewport={defaultViewport}
          fitView={!wasSaved && model.nodes.length > 0}
          // A diagram arrived at through a block while presenting is shown whole, with the room the caption bar needs.
          fitViewOptions={initialFitOptions}
          minZoom={ZOOM_LIMITS.min}
          maxZoom={ZOOM_LIMITS.max}
          deleteKeyCode={presenting || viewOnly ? null : ['Backspace', 'Delete']}
          multiSelectionKeyCode={['Meta', 'Control', 'Shift']}
          // While presenting nothing can be picked up or chosen: the diagram is only watched. In view-friendly mode
          // (default below 600px) blocks stay put so finger-panning never moves them by mistake, while tapping still inspects.
          nodesDraggable={tool === 'select' && !presenting && !recording && !viewOnly}
          nodesConnectable={!presenting && !recording && !viewOnly}
          elementsSelectable={!presenting && !recording}
          // With the box tool, a drag on empty canvas draws a box round blocks instead of moving the view.
          selectionOnDrag={tool === 'box'}
          panOnDrag={tool !== 'box'}
          // Links are drawn by dragging from a block's dot. Letting go over empty canvas adds a block
          // there, joined to it. Clicking one block and then another is done by the connect tool, in
          // our own handler above.
          connectOnClick={false}
          onNodeClick={onNodeClick}
          onEdgeClick={onEdgeClick}
          // While presenting, a click on the canvas goes on to the next step, the way a click advances slides.
          onPaneClick={presenting ? () => void stepPresentation('next') : undefined}
          onNodeContextMenu={(event, node) => openMenu(event, 'node', node.id)}
          onEdgeContextMenu={(event, edge) => openMenu(event, 'edge', edge.id)}
          onPaneContextMenu={(event) => openMenu(event, 'pane')}
          onMoveStart={() => useUi.getState().setContextMenu(null)}
          snapToGrid
          snapGrid={[1, 1]}
          zoomOnDoubleClick={false}
          connectionLineComponent={FloatingConnectionLine}
          connectionRadius={32}
          isValidConnection={isValidConnection}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          onConnectEnd={onConnectEnd}
          onBeforeDelete={onBeforeDelete}
          onNodeDragStart={onNodeDragStart}
          onNodeDrag={onNodeDrag}
          onNodeDragStop={onNodeDragStop}
          onMoveEnd={onMoveEnd}
          onViewportChange={onViewChange}
        >
          <Background variant={BackgroundVariant.Dots} gap={24} size={1.25} color="var(--grid-dot)" />
          {/* The controls and the small map are for drawing. A presentation shows the diagram and nothing else.
              The small map is off until it is switched on under More: it takes the corner a diagram often reaches. */}
          {!presenting && model.nodes.length > 0 && (
            <Controls position="bottom-left" showInteractive={false} fitViewOptions={fitButtonOptions} onFitView={followWhole} onZoomIn={leaveWhole} onZoomOut={leaveWhole}>
              <ZoomReadout onReset={leaveWhole} />
            </Controls>
          )}
          {!presenting && miniMapShown && model.nodes.length > 0 && (
            <MiniMap
              position="bottom-right"
              pannable
              zoomable
              nodeColor={(node) => blockColours.get(node.id) ?? 'var(--ink-300)'}
              nodeStrokeWidth={0}
              nodeBorderRadius={3}
              className="canvas__minimap"
            />
          )}
        </ReactFlow>
      </LinkWords.Provider>

      <LinkWordsCut over={cutAround} words={words} />
      {model.nodes.length === 0 && !draggingType && <EmptyCanvas />}
      <LayerBands />
      {/* The key to the diagram stays in a presentation when it is on. */}
      {legendShown && <LegendPanel />}
      {!presenting && (
        <>
          <SelectionFrame />
          {/* The recording banner sits where the selection bar would. */}
          {!recording && <SelectionBar />}
          <QuickAdd />
          <ContextMenu />
          <RemoveDialog />
          <DeleteDialog />
        </>
      )}
      {recording && <RecordingBanner />}
      {comparisonShown && <ComparisonBanner shown={comparisonShown} marks={comparison} />}
      {/* The questions of a badge are listed beside it, over everything on the canvas. A talk shows the diagram and nothing else. */}
      {!presenting && <QuestionTip />}
      {/* What the tool in use does next, floating over the canvas: the line under it keeps its one row. */}
      {presenting ? null : <ToolHint />}
      {/* The way into a talk is on the canvas, but not while an audience is watching or a scenario is being recorded. */}
      {!presenting && !recording && !comparison && (
        <>
          <BlocksButton />
          <PlayButton />
        </>
      )}
    </div>
  )
}
