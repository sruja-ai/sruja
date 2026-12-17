import { Background, BackgroundVariant, Controls, MiniMap, ReactFlow, useNodesInitialized, useReactFlow } from '@xyflow/react'
import type { Viewport } from '@xyflow/react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import '@xyflow/react/style.css'
import './nodes.css'
import './tools.css'
import './present.css'
import { startersOf } from '../packs/resolve.ts'
import { bundledExamples } from '../state/examples.ts'
import { BUNDLED_SAMPLES, type Sample } from '../state/examples.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { cameraTime, stepPresentation } from '../state/playback.ts'
import { centreOfView, followFromOpening, keepWhole, openSample, putViewBack, showBlock, showMoved, START_VIEW, ZOOM_LIMITS } from './focus.ts'
import { dropIn } from '../state/starters.ts'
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
import { SelectionBar } from './SelectionBar.tsx'
import { ToolHint } from './ToolHint.tsx'
import { SelectionFrame } from './SelectionFrame.tsx'
import { LinkWordsCut } from './LinkWordsCut.tsx'
import { RecordingBanner } from './RecordingBanner.tsx'
import { PlayButton } from './PlayButton.tsx'
import { useCanvasChangeHandlers } from './useCanvasChangeHandlers.ts'
import { useCanvasClicks } from './useCanvasClicks.ts'
import { useCanvasDragHandlers } from './useCanvasDragHandlers.ts'
import { useLinkDragHandlers } from './useLinkDragHandlers.ts'
import { useDrawnDiagram } from './useDrawnDiagram.ts'
import { useFitOptions } from './useFitOptions.ts'
import { usePresentationCamera } from './usePresentationCamera.ts'
import { useSelectionPrune } from './useSelectionPrune.ts'
import { LinkWords } from './edges/linkWords.ts'
import { LINK_WORDS } from './routing.ts'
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
  const showRequest = useUi((state) => state.showRequest)
  const focusRequest = useUi((state) => state.focusRequest)
  const nodesInitialized = useNodesInitialized()
  const recording = useUi((state) => state.recording)
  const viewOnly = useUi((state) => state.viewOnly)
  const presenting = useUi((state) => state.presenting)
  const legendShown = useUi((state) => state.legendShown)
  const miniMapShown = useUi((state) => state.miniMapShown)
  const flow = useReactFlow()
  const surface = useRef<HTMLDivElement>(null)

  const { nodes, edges, words, cutAround, blockColours } = useDrawnDiagram()
  useSelectionPrune(model)
  usePresentationCamera(flow)
  const { onNodesChange, onEdgesChange } = useCanvasChangeHandlers()
  const { openMenu, onNodeClick } = useCanvasClicks()
  const { onConnect, isValidConnection, onConnectEnd } = useLinkDragHandlers(flow)
  const { overCanvas, onDragOver, onDragLeave, onDrop, onNodeDrag, onNodeDragStop, onNodeDragStart } = useCanvasDragHandlers(flow, packs)
  const { initialFitOptions, fitButtonOptions } = useFitOptions(presenting)

  // A change that moved blocks, such as taking them off one another, asks for them to be shown.
  useEffect(() => {
    if (showRequest) showMoved(flow, showRequest)
  }, [showRequest, flow])

  // A block chosen from search or "Appears in" waits until the diagram's blocks are drawn and
  // measured before moving the view to it.
  useEffect(() => {
    if (!focusRequest || !nodesInitialized) return
    const frame = requestAnimationFrame(() => {
      const current = useUi.getState().focusRequest
      if (!current || current.diagramId !== useDiagrams.getState().id) return
      if (!flow.getNode(current.blockId)) return
      useUi.getState().setFocusRequest(null)
      showBlock(flow, current.blockId, cameraTime(250))
    })
    return () => cancelAnimationFrame(frame)
  }, [focusRequest, nodesInitialized, flow])

  // What the diagram opened on, for the moment its canvas is first drawn. Whether the view then goes on following the whole
  // diagram is decided there (followFromOpening), once: the canvas is started afresh for each diagram.
  const opening = useRef({ flow, saved: wasSaved, ids: model.nodes.map((node) => node.id) })
  useEffect(() => {
    followFromOpening(opening.current.flow, opening.current.ids, opening.current.saved)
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

  /** The zoom of the view, told to the canvas, without the canvas being drawn again for it. */
  const onZoom = useCallback((next: Viewport) => surface.current?.style.setProperty('--zoom', next.zoom.toFixed(4)), [])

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

  // A move of the view that has ended is kept as the diagram's view. One made by hand also ends the view following the whole
  // diagram: a drag and a turn of the wheel bring an event of their own, where a move made by code brings none. While a talk is on
  // the camera is the talk's: where it goes is neither, and the view is put back when the talk ends.
  const onMoveEnd = (event: MouseEvent | TouchEvent | null, next: Viewport) => {
    if (useUi.getState().presenting !== null) return
    if (event !== null) leaveWhole()
    onViewportChange(next)
  }

  return (
    <div
      ref={surface}
      className={`canvas${overCanvas && draggingType ? ' is-dropping' : ''}${tool !== 'select' ? ` canvas--${tool}` : ''}${recording ? ' canvas--recording' : ''}${viewOnly && !presenting ? ' canvas--viewing' : ''}${presenting ? ' canvas--presenting' : ''}`}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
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
          onViewportChange={onZoom}
        >
          <Background variant={BackgroundVariant.Dots} gap={24} size={1.25} color="var(--grid-dot)" />
          {/* The controls and the small map are for drawing. A presentation shows the diagram and nothing else.
              The small map is off until it is switched on under More: it takes the corner a diagram often reaches. */}
          {!presenting && <Controls position="bottom-left" showInteractive={false} fitViewOptions={fitButtonOptions} onFitView={followWhole} onZoomIn={leaveWhole} onZoomOut={leaveWhole} />}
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
      {/* The questions of a badge are listed beside it, over everything on the canvas. A talk shows the diagram and nothing else. */}
      {!presenting && <QuestionTip />}
      {/* What the tool in use does next, floating over the canvas: the line under it keeps its one row. */}
      {presenting ? null : <ToolHint />}
      {/* The way into a talk is on the canvas, but not while an audience is watching or a scenario is being recorded. */}
      {!presenting && !recording && <PlayButton />}
    </div>
  )
}

/**
 * What the canvas says while there is nothing drawn on it: how to start, the example, and what each pack offers to
 * start from. While the blocks panel is put away it says how to get a block all the same, and offers to show it.
 */
export function EmptyCanvas() {
  const packs = useDiagram((state) => state.packs)
  const paletteOpen = useUi((state) => state.paletteOpen)
  const flow = useReactFlow()
  const starters = useMemo(() => startersOf(packs), [packs])
  // Every example there is, so a sample diagram of a pack is one click away too.
  const [samples, setSamples] = useState<Sample[] | null>(null)
  useEffect(() => {
    void bundledExamples().then(setSamples)
  }, [])
  return (
    <div className="canvas-empty">
      <div className="canvas-empty__art" aria-hidden="true">
        <span className="canvas-empty__block" />
        <span className="canvas-empty__link" />
        <span className="canvas-empty__block canvas-empty__block--far" />
      </div>
      <h2 className="canvas-empty__title">Start with one block</h2>
      <p className="canvas-empty__text">
        {paletteOpen
          ? 'Drag a block from the left.'
          : // In a window too narrow for both panels, the blocks panel starts put away.
            'Type anywhere on the canvas to find one, or show the blocks panel to drag a block from it.'}{' '}
        To join two blocks, drag from the dot on a block's edge and drop on the other.
      </p>
      <button
        type="button"
        className="button button--primary"
        disabled={!samples}
        onClick={() => {
          const first = samples?.[0]
          if (first) openSample(first, flow)
        }}
      >
        Load an example
      </button>
      <button type="button" className="button" onClick={() => useUi.getState().setDescribing(true)}>
        Describe your system
      </button>
      {/* A fresh architecture starts here too: its system and its empty overview, beside whatever is kept. */}
      <button type="button" className="button" onClick={() => void useDiagrams.getState().create()}>
        New system
      </button>
      {!paletteOpen && (
        <div className="canvas-empty__starters">
          <span className="canvas-empty__text">Or show the blocks panel:</span>
          <button type="button" className="button" onClick={() => useUi.getState().togglePalette()}>
            Show the blocks panel
          </button>
        </div>
      )}
      {/* The row is drawn from the first paint, waiting for the packs: arriving only when they had
        loaded, it would push the buttons above it while a click was on its way to one. */}
      <div className="canvas-empty__starters">
        <span className="canvas-empty__text">Or open a sample diagram:</span>
        {BUNDLED_SAMPLES.map((sample) => (
          <button
            key={`${sample.packId}:${sample.id}`}
            type="button"
            className="button"
            title={sample.description}
            disabled={!samples}
            onClick={() => {
              const found = samples?.find((one) => one.packId === sample.packId && one.id === sample.id)
              if (found) openSample(found, flow)
            }}
          >
            {sample.name}
          </button>
        ))}
      </div>
      {starters.length > 0 && (
        <div className="canvas-empty__starters">
          <span className="canvas-empty__text">Or start from a piece:</span>
          {starters.map((starter) => (
            <button key={`${starter.packId}:${starter.id}`} type="button" className="button" onClick={() => dropIn(starter, centreOfView(flow))}>
              {starter.name}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
