import { Background, BackgroundVariant, Controls, MiniMap, ReactFlow, ViewportPortal, useNodesInitialized, useReactFlow } from '@xyflow/react'
import type { Viewport } from '@xyflow/react'
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { lazyPart } from '../panels/lazyPart.ts'
import '@xyflow/react/style.css'
import './nodes.css'
import './tools.css'
import './present.css'
import './proposalOverlay.css'
import { EmptyCanvas } from './EmptyCanvas.tsx'
import { useDiagrams } from '../state/diagrams.ts'
import { cameraTime, stepPresentation } from '../state/playback.ts'
import { diagramWhollyInView, firstFit, fitViewNow, firstFitOptions, fitLinkedBlock, fitZoomOfWhole, followFromOpening, keepWhole, lookAtBlocks, putViewBack, showBlock, START_VIEW, ZOOM_LIMITS, READABLE_FIT } from './focus.ts'
import { requestedDiagramOnArrival, markOverviewLanding, phoneOpensOnOverview, visitOverview } from '../state/overviewNavigation.ts'
import { compactReviewWindow, useHighContrast } from '../state/layout.ts'
import { focusBlock } from './focusedItem.ts'
import { markChromeOverContent } from './chromeOverContent.ts'
import { useDiagram } from '../state/store.ts'
import { useEditingLocked, useViewOnlyChrome } from '../state/editingLock.ts'
import { useProposalPreview } from '../state/proposalPreview.ts'
import { showMarks } from '../state/reviewMarks.ts'
import { useUi } from '../state/ui.ts'
import { BlockFocusPill } from './BlockFocusPill.tsx'
import { ConnectionFocusPill } from './ConnectionFocusPill.tsx'
import { FitAllPill } from './FitAllPill.tsx'
import { FloatingConnectionLine } from './edges/FloatingConnectionLine.tsx'
import { FlowEdge } from './edges/FlowEdge.tsx'
import { BlockNode } from './nodes/BlockNode.tsx'
import { GroupNode } from './nodes/GroupNode.tsx'
import { NoteNode } from './nodes/NoteNode.tsx'
import { RemoveDialog } from '../panels/RemoveDialog.tsx'
import { DeleteDialog } from '../panels/DeleteDialog.tsx'
import { ProposalLegend } from '../panels/ProposalLegend.tsx'
import { requestRemoval } from './remove.ts'
import { LayerBands } from './LayerBands.tsx'
import { LegendPanel } from './LegendPanel.tsx'
import { ContextMenu } from './ContextMenu.tsx'
import { QuickAdd } from './QuickAdd.tsx'
import { QuestionTip } from './QuestionTip.tsx'
import { ZoomReadout } from './ZoomReadout.tsx'
import { ToolHint } from './ToolHint.tsx'
import { SelectionFrame } from './SelectionFrame.tsx'
import { LinkWordsCut } from './LinkWordsCut.tsx'
import { ComparisonBanner } from './ComparisonBanner.tsx'
import { RecordingBanner } from './RecordingBanner.tsx'
import { PlayButton } from './PlayButton.tsx'
import { CanvasAdd } from './CanvasAdd.tsx'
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
import { useZoomDetail } from './useZoomDetail.ts'
import { LinkWords } from './edges/linkWords.ts'
import { LINK_WORDS } from './routing.ts'
import { selectionAnnouncement } from './toFlow.ts'
import type { DiagramFlowNode, LinkFlowEdge } from './toFlow.ts'
import { withPreviewFlow } from './previewFlow.ts'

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
const SnapGuides = lazyPart(() => import('./SnapGuides.tsx').then((part) => ({ default: part.SnapGuides })))
const SelectionBar = lazyPart(() => import('./SelectionBar.tsx').then((part) => ({ default: part.SelectionBar })))
const DecisionReturnSync = lazyPart(() => import('./edges/DecisionMarkerButton.tsx').then((part) => ({ default: part.DecisionReturnSync })))

export type CanvasProps = {
  /** Where the view was left last time, if it was saved. */
  viewport: Viewport | null
  onViewportChange: (viewport: Viewport) => void
}

/** The drawing surface. React Flow draws it; the diagram store is the only source of truth. */
export function Canvas({ viewport, onViewportChange }: CanvasProps) {
  return <CanvasSurface defaultViewport={viewport ?? START_VIEW} wasSaved={viewport !== null} onViewportChange={onViewportChange} />
}

type SurfaceProps = { defaultViewport: Viewport; wasSaved: boolean; onViewportChange: (viewport: Viewport) => void }

function CanvasSurface({ defaultViewport, wasSaved, onViewportChange }: SurfaceProps) {
  const model = useDiagram((state) => state.model)
  const packs = useDiagram((state) => state.packs)
  const viewFollows = useUi(state => state.viewFollows)
  const draggingType = useUi((state) => state.dragging)
  const tool = useUi((state) => state.tool)
  const focusRequest = useUi((state) => state.focusRequest)
  const nodesInitialized = useNodesInitialized(), recording = useUi((state) => state.recording), locked = useEditingLocked(), viewOnly = useViewOnlyChrome()
  const presenting = useUi((state) => state.presenting), legendShown = useUi((state) => state.legendShown)
  const miniMapShown = useUi((state) => state.miniMapShown)
  const delta = useProposalPreview((state) => state.delta), checked = useProposalPreview((state) => state.checked)
  const hasSnapGuides = useUi((state) => state.snapGuides.length > 0), hasSelection = useUi((state) => state.selected.nodes.length > 0 || state.selected.edges.length > 0)
  const highContrast = useHighContrast()
  const flow = useReactFlow()
  const surface = useRef<HTMLDivElement>(null)
  const labelOverlay = useRef<HTMLDivElement>(null)

  const [zoomedOut, setZoomedOut] = useState(false)
  const drawn = useDrawnDiagram(zoomedOut)
  const { cutAround, blockColours, comparisonShown, comparison, blockFocused, fadedAround, fadedConnection } = drawn
  // While a proposal is previewed, what it would add is drawn beside the drawing as ghosts, and the words on the
  // connections are gathered again, since a ghost may have moved a connection.
  const uiSelected = useUi((state) => state.selected)
  const marked = useUi(showMarks)
  const preview = useMemo(() => (delta && checked ? withPreviewFlow(drawn.nodes, drawn.edges, delta, checked, model, packs, new Set([...uiSelected.nodes, ...uiSelected.edges]), marked) : null), [delta, checked, drawn.nodes, drawn.edges, model, packs, uiSelected, marked])
  const nodes = preview?.nodes ?? drawn.nodes
  const edges = preview?.edges ?? drawn.edges
  const words = useMemo(() => (preview ? edges.flatMap((edge) => edge.data?.route?.label ?? []) : drawn.words), [preview, edges, drawn.words])
  const announcement = useMemo(() => selectionAnnouncement(nodes, edges), [nodes, edges])
  useSelectionPrune(model)
  usePresentationCamera(flow)
  const { onNodesChange, onEdgesChange } = useCanvasChangeHandlers()
  const { openMenu, onPointerDownCapture, onNodeClick, onEdgeClick } = useCanvasClicks(fadedAround)
  const { onConnect, isValidConnection, onConnectEnd, onConnectStart } = useLinkDragHandlers(flow)
  const { overCanvas, onDragOver, onDragLeave, onDrop, onNodeDrag, onNodeDragStop, onNodeDragStart } = useCanvasDragHandlers(flow, packs)
  const { initialFitOptions, fitButtonOptions } = useFitOptions(presenting)

  useShowRequest(flow)

  // Whether a word about the floored first fit still stands over the canvas, until it is used or put away.
  const [linkedPhone] = useState(() => !presenting && compactReviewWindow() && requestedDiagramOnArrival())
  // The initial viewport is for measuring. Reveal the blocks after their first fit.
  const [measuring, setMeasuring] = useState(() => !wasSaved && model.nodes.length > 0)
  // Whether the drawing was on the canvas when it opened. Then its first fit is the canvas's own, in one move (firstFit below),
  // and not the canvas library's, which lays the top of a tall drawing under what stands at the head of the canvas and would
  // need a second move to mend: a drawing that arrives in a canvas that opened empty is still fitted by the library.
  const [drewAtOpening] = useState(() => model.nodes.length > 0)
  const [fitAllShown, setFitAllShown] = useState(false)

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
  // `fresh` says whether what opens has no view of its own, so it opens on a fit: asked once, at the arrival.
  const opening = useRef({ flow, saved: wasSaved ? defaultViewport : null, fresh: !wasSaved, ids: model.nodes.map((node) => node.id) })
  useEffect(() => {
    const { flow, saved, ids } = opening.current
    if (saved && saved.zoom < ZOOM_LIMITS.min) void flow.setViewport(saved)
    followFromOpening(flow, ids, saved !== null)
  }, [])

  // A drawing that opens with no view of its own is fitted whole, and the fit's zoom is measured once the blocks stand on
  // the page. Under the readable line, the desk floor of a first fit has left part of the drawing outside: on a phone the
  // overview says what the system is for instead, at full size, the drawing one switch away; a deep link that names one
  // block (`&b=`) is brought to that block at a readable size; and on a desk a word over the canvas offers the whole
  // drawing. A view the person saved is theirs, and none of this takes it from them.
  useEffect(() => {
    if (!opening.current.fresh) return
    // A canvas that opened empty is left to the canvas library, whose fitView prop fits the drawing when it arrives. The
    // canvas's own first fit is for a drawing on the canvas at opening, measured a frame in: the two never both run.
    if (!drewAtOpening) {
      opening.current.fresh = false
      return
    }
    if (!nodesInitialized) return
    // Measured a frame in, on the page as it settled, the way a block chosen from search is.
    const frame = requestAnimationFrame(() => {
      opening.current.fresh = false
      // The first fit, before the drawing is shown and in one move: a view moved after its first fit looks like a jump.
      if (!linkedPhone) firstFit(flow, initialFitOptions)
      setMeasuring(false)
      const zoom = fitZoomOfWhole(flow)
      if (zoom === null) return
      if (linkedPhone && zoom >= READABLE_FIT) fitViewNow(flow, firstFitOptions(false))
      if (zoom >= READABLE_FIT) return
      const ui = useUi.getState()
      if (phoneOpensOnOverview()) {
        markOverviewLanding(useDiagrams.getState().id)
        visitOverview('home')
        return
      }
      const linked = ui.selected.nodes.length === 1 ? ui.selected.nodes[0] : undefined
      if (compactReviewWindow() && linked !== undefined) fitLinkedBlock(flow, linked)
      else if (ui.presenting === null && (!compactReviewWindow() || linkedPhone)) {
        if (compactReviewWindow()) fitViewNow(flow, firstFitOptions(false, false))
        if (!diagramWhollyInView(flow)) setFitAllShown(true)
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [nodesInitialized, flow, linkedPhone, initialFitOptions, drewAtOpening])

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
      if (useUi.getState().presenting) return
      if (useUi.getState().viewFollows) keepWhole(flow, before, cameraTime(250))
      setFitAllShown((shown) => (shown && diagramWhollyInView(flow) ? false : shown))
      markChromeOverContent(canvas)
    })
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [flow])

  const applyZoom = useZoomDetail(surface, labelOverlay, flow, nodes, blockFocused, setZoomedOut)

  // The controls standing over the canvas stand back over the drawing once it is on show, and again whenever it changes.
  useEffect(() => {
    if (measuring) return
    const frame = requestAnimationFrame(() => {
      if (surface.current) markChromeOverContent(surface.current)
    })
    return () => cancelAnimationFrame(frame)
  }, [measuring, nodes])

  const { moving, onMoveEnd: keepMoveEnd } = useKeptView(leaveWhole, onViewportChange)

  /**
   * The view as it changes, by a drag as by a zoom: remembered for the diagram, and its zoom told to the canvas
   * without the canvas being drawn again for it. It is the canvas library's own `onViewportChange` that calls here.
   */
  const onViewChange = useCallback(
    (next: Viewport) => {
      moving(next)
      applyZoom(next.zoom)
    },
    [moving, applyZoom],
  )

  const onMoveEnd = useCallback(
    (event: MouseEvent | TouchEvent | null, next: Viewport) => {
      keepMoveEnd(event, next)
      applyZoom(next.zoom, true)
      if (useUi.getState().presenting === null) {
        setFitAllShown((shown) => (shown && diagramWhollyInView(flow, next) ? false : shown))
      }
      // Once the view has settled, the controls standing over the canvas stand back where it has put the drawing under them.
      if (surface.current && !surface.current.hasAttribute('data-measuring')) markChromeOverContent(surface.current)
    },
    [keepMoveEnd, applyZoom, flow],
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
      data-measuring={measuring && model.nodes.length > 0 || undefined}
      data-high-contrast={highContrast ? 'true' : undefined}
      data-block-focus={blockFocused ? 'true' : undefined}
      className={`canvas${overCanvas && draggingType ? ' is-dropping' : ''}${tool !== 'select' ? ` canvas--${tool}` : ''}${recording ? ' canvas--recording' : ''}${viewOnly && !presenting ? ' canvas--viewing' : ''}${presenting ? ' canvas--presenting' : ''}`}
      onPointerDownCapture={onPointerDownCapture}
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
          fitView={viewFollows && !wasSaved && !linkedPhone && !drewAtOpening && model.nodes.length > 0}
          // A diagram arrived at through a block while presenting is shown whole, with the room the caption bar needs.
          fitViewOptions={initialFitOptions}
          minZoom={ZOOM_LIMITS.min}
          maxZoom={ZOOM_LIMITS.max}
          deleteKeyCode={presenting || locked ? null : ['Backspace', 'Delete']}
          multiSelectionKeyCode={['Meta', 'Control', 'Shift']}
          // While presenting nothing can be picked up or chosen: the diagram is only watched. In view-friendly mode
          // (default below 600px) blocks stay put so finger-panning never moves them by mistake, while tapping still inspects.
          nodesDraggable={tool === 'select' && !presenting && !recording && !locked}
          nodesConnectable={!presenting && !recording && !locked}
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
          onPaneClick={presenting ? () => void stepPresentation('next') : (event) => {
            if (event.detail !== 2 || locked || recording || comparisonShown || tool !== 'select') return
            const spot = { x: event.clientX, y: event.clientY }
            useUi.getState().setQuickAdd({ ...spot, query: '', sketch: true, placeAt: flow.screenToFlowPosition(spot) })
          }}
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
          onConnectStart={onConnectStart}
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
          {hasSnapGuides && <ViewportPortal><Suspense fallback={null}><SnapGuides zoom={flow.getZoom()} /></Suspense></ViewportPortal>}
        </ReactFlow>
      </LinkWords.Provider>

      <LinkWordsCut over={cutAround} words={words} />
      <div ref={labelOverlay} className="zoom-floating-labels" aria-hidden="true" />
      {model.nodes.length === 0 && !draggingType && <EmptyCanvas />}
      <LayerBands />
      {/* The key to the diagram stays in a presentation when it is on. */}
      {legendShown && <LegendPanel />}
      {!presenting && (
        <>
          <SelectionFrame />
          {/* The recording banner sits where the selection bar would. */}
          {!recording && hasSelection && <Suspense fallback={null}><SelectionBar /></Suspense>}
          <QuickAdd />
          <ContextMenu />
          <RemoveDialog />
          <DeleteDialog />
        </>
      )}
      {recording && <RecordingBanner />}
      {comparisonShown && <ComparisonBanner shown={comparisonShown} marks={comparison} />}
      {/* The key to the marks a previewed proposal leaves on the canvas, at its foot. */}
      {delta && <ProposalLegend />}
      {/* The questions of a badge are listed beside it, over everything on the canvas. A talk shows the diagram and nothing else. */}
      {!presenting && <QuestionTip />}{!presenting && Boolean(model.decisionBindings) && <Suspense fallback={null}><DecisionReturnSync flow={flow} /></Suspense>}
      {/* What the tool in use does next, floating over the canvas: the line under it keeps its one row. */}
      {presenting ? null : <ToolHint />}
      {/* A first fit stopped by the readable floor says so, and offers the whole drawing. A talk shows the diagram and nothing else. */}
      {fitAllShown && presenting === null && <FitAllPill flow={flow} onPutAway={() => setFitAllShown(false)} />}
      {fadedAround !== null && <BlockFocusPill blockId={fadedAround} />}
      {fadedAround === null && fadedConnection && !presenting && !recording && !highContrast && <ConnectionFocusPill edgeId={fadedConnection} />}
      {/* The way into a talk is on the canvas, but not while an audience is watching or a scenario is being recorded. */}
      {!presenting && !recording && !comparison && (
        <>
          <CanvasAdd />
          <PlayButton />
        </>
      )}
    </div>
  )
}
