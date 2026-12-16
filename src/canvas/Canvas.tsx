import { Background, BackgroundVariant, Controls, MiniMap, ReactFlow, useNodesInitialized, useReactFlow } from '@xyflow/react'
import type { Connection, FitViewOptions, NodeChangeset, EdgeChangeset, OnConnect, OnConnectEnd, Viewport } from '@xyflow/react'
import { Play } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { DragEvent, MouseEvent as ReactMouseEvent } from 'react'
import '@xyflow/react/style.css'
import './canvas.css'
import { startSizeOf } from '../model/blockText.ts'
import { boundsOf, canJoin, groupKind, isGroup, rectOf } from '../model/groups.ts'
import { isNote } from '../model/notes.ts'
import type { Rect } from '../model/groups.ts'
import { spotOf } from '../model/playback.ts'
import type { Move, Point, Size } from '../model/ops.ts'
import { paletteEntry, startersOf } from '../packs/resolve.ts'
import { diagramsKept, useDiagrams } from '../state/diagrams.ts'
import { bundledExamples } from '../state/examples.ts'
import { BUNDLED_SAMPLES, type Sample } from '../state/examples.ts'
import { useOverlappingIds } from '../state/overlaps.ts'
import { cameraTime, enterDiagram, goingInto, openFlowOf, playableOf, present, recordBackUp, recordBlock, stepPresentation, stopRecording, useStage } from '../state/playback.ts'
import type { Finding } from '../rules/types.ts'
import { dropIn } from '../state/starters.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { groupUnder, landed } from './dropping.ts'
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
import { connectClick } from './connectTool.ts'
import { centreOfView, fitViewNow, FIT_ROOM, followFromOpening, fullyOnScreen, keepWhole, openSample, putViewBack, roomFor, showBlock, showMoved, STEP_VIEW, START_VIEW, WHOLE_VIEW, withFootRoom, ZOOM_LIMITS } from './focus.ts'
import { toFlowEdges, toFlowNodes } from './toFlow.ts'
import type { DiagramFlowNode, LinkFlowEdge } from './toFlow.ts'
import { LinkWords } from './edges/linkWords.ts'
import { LINK_WORDS, routesOf, WORDS_MARGIN } from './routing.ts'

/** How much of the canvas beyond the outermost blocks the lines of connections may be drawn in. */
const CUT_MARGIN = 200

/** How long the view rests on a block before the presentation goes into the diagram it opens: the time the camera takes to close in, and a moment on the block itself. */
const INTO_HOLD = 1100

const NOTHING: ReadonlySet<string> = new Set()
/** The questions on show while an audience is watching: none. */
const NO_QUESTIONS: readonly Finding[] = []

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
  const findings = useDiagram((state) => state.findings)
  const selectedNodes = useUi((state) => state.selected.nodes)
  const selectedEdges = useUi((state) => state.selected.edges)
  const draggingType = useUi((state) => state.dragging)
  const tool = useUi((state) => state.tool)
  const layerFocus = useUi((state) => state.layerFocus)
  const showRequest = useUi((state) => state.showRequest)
  const focusRequest = useUi((state) => state.focusRequest)
  const panelOpen = useUi((state) => state.panelOpen)
  const nodesInitialized = useNodesInitialized()
  const recording = useUi((state) => state.recording)
  const viewOnly = useUi((state) => state.viewOnly)
  const presenting = useUi((state) => state.presenting)
  const followCamera = useUi((state) => state.followCamera)
  const legendShown = useUi((state) => state.legendShown)
  const miniMapShown = useUi((state) => state.miniMapShown)
  // The step of a flow on show: the one being presented, or the one chosen in the Flows tab.
  const stage = useStage()
  const [overCanvas, setOverCanvas] = useState(false)
  const flow = useReactFlow()
  const surface = useRef<HTMLDivElement>(null)

  const nodeSelection = useMemo(() => new Set(selectedNodes), [selectedNodes])
  const edgeSelection = useMemo(() => new Set(selectedEdges), [selectedEdges])
  // While an audience is watching, or a scenario is being recorded, nothing is picked out: the selection stays as it was, but is not shown.
  const shown = presenting || recording
  const pickedNodes = useMemo(() => (shown ? NOTHING : nodeSelection), [shown, nodeSelection])
  const pickedEdges = useMemo(() => (shown ? NOTHING : edgeSelection), [shown, edgeSelection])
  // While a layer is highlighted, or a step of a flow is on show, everything else is dimmed: blocks, groups and the
  // connections that touch them. What the step lights up, or marks as down, is marked for the canvas to draw.
  const marks = useMemo(() => {
    const inLayer = new Set(model.nodes.filter((node) => node.layer === layerFocus).map((node) => node.id))
    const spot = stage ? spotOf(model, stage.frame) : undefined
    return {
      nodes: new Set(model.nodes.filter((node) => (layerFocus !== null && !inLayer.has(node.id)) || spot?.dimmedBlocks.has(node.id)).map((node) => node.id)),
      edges: new Set(model.edges.filter((edge) => (layerFocus !== null && (!inLayer.has(edge.from) || !inLayer.has(edge.to))) || spot?.dimmedLinks.has(edge.id)).map((edge) => edge.id)),
      lit: spot?.lit,
      down: spot?.down,
      travelling: spot?.travelling,
      // Which step is on show, so a connection's motion is begun again each time the step changes.
      playing: spot ? (stage?.frame.step?.id ?? null) : null,
    }
  }, [model, layerFocus, stage])
  // What sits on top of something else is outlined, so it can be found and moved.
  const overlapping = useOverlappingIds()
  // While an audience is watching, no question is counted on a block or a connection: the counts are for the people
  // drawing, and a talk shows the diagram and nothing else.
  const asked = useMemo(() => (presenting ? NO_QUESTIONS : findings), [presenting, findings])
  // The connections with an open question about them carry a badge for it, as a block does, so the router finds each a place.
  const askedLinks = useMemo(() => new Set(asked.map((finding) => finding.targetId)), [asked])
  // Every connection's line is worked out from where the blocks sit: once for each change to the
  // diagram, and not again when only the selection changes.
  const routes = useMemo(() => routesOf(model, askedLinks), [model, askedLinks])
  const nodes = useMemo(
    () => toFlowNodes(model, pickedNodes, asked, { dimmed: marks.nodes, overlapping, lit: marks.lit, down: marks.down }, packs),
    [model, pickedNodes, asked, marks, overlapping, packs],
  )
  const edges = useMemo(
    () => toFlowEdges(model, pickedEdges, { dimmed: marks.edges, travelling: marks.travelling, playing: marks.playing }, routes, asked),
    [model, pickedEdges, marks, routes, asked],
  )
  // The words on the connections, and the piece of the canvas they may be cut out of the lines in.
  const words = useMemo(() => edges.flatMap((edge) => edge.data?.route?.label ?? []), [edges])
  const cutAround = useMemo(() => boundsOf(model.nodes.map((node) => rectOf(model, node.id))), [model])
  const blockColours = useMemo(
    () =>
      new Map(
        model.nodes.map((node) => [
          node.id,
          // A group takes the colour of its kind on the small map, as it does on the canvas.
          isGroup(node) ? `var(--group-${groupKind(node)})` : (paletteEntry(packs, node.type)?.colour ?? 'var(--ink-300)'),
        ]),
      ),
    [model, packs],
  )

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

  // While presenting, the camera follows: each step fills the view with what it lights, and a frame that shows the
  // whole diagram fits all of it. The first frame comes just as the canvas has been given the whole window, so the
  // fit is made against the canvas as it is sized then, and not as it was a frame before. The presenter can turn
  // following off. A step only previewed in the editor is brought into view when it is off screen, and without the
  // zoom changing.
  useEffect(() => {
    if (!stage) return
    // A step that goes into the diagram a block opens closes in on that block alone, whoever else it lights.
    const into = presenting ? goingInto(presenting, stage) : null
    const lit = stage.frame.whole ? [] : into ? [into] : [...stage.frame.lit]

    if (presenting) {
      if (!followCamera) return
      fitViewNow(flow, roomFor(lit.length === 0 ? { ...WHOLE_VIEW, duration: cameraTime(450) } : { ...STEP_VIEW, nodes: lit.map((id) => ({ id })), duration: cameraTime(450) }))
      return
    }

    if (lit.length === 0) {
      if (!fullyOnScreen(flow, model.nodes.map((node) => node.id), 24)) void flow.fitView({ padding: withFootRoom(FIT_ROOM), maxZoom: flow.getZoom(), duration: cameraTime(300) })
      return
    }
    if (!fullyOnScreen(flow, lit, 120)) void flow.fitView({ nodes: lit.map((id) => ({ id })), padding: withFootRoom(120), maxZoom: flow.getZoom(), duration: cameraTime(350) })
  }, [stage, presenting, followCamera, flow, model.nodes])

  // When a talk ends the diagram's view is put back: whole, where it went on showing the whole diagram, and as it was left where it had
  // been moved by hand. The talk kept nothing of where its camera went (`onMoveEnd`), so both are as they were before it began.
  const wasTalking = useRef(presenting !== null)
  useEffect(() => {
    const talking = presenting !== null
    if (wasTalking.current && !talking) putViewBack(flow, useDiagrams.getState().viewport, useUi.getState().viewFollows)
    wasTalking.current = talking
  }, [presenting, flow])

  // A step that goes into the diagram a block opens first closes in on the block, and then that diagram is shown. A step marked to go in, but
  // whose block opens nothing kept here, only lights the block. Coming back to such a step goes in again, unless the presenter brought
  // the talk back from it and the presentation has not left the step since.
  const into = presenting && stage ? goingInto(presenting, stage) : null
  useEffect(() => {
    if (!into) return
    const going = setTimeout(() => void enterDiagram(into, 'step'), cameraTime(INTO_HOLD))
    return () => clearTimeout(going)
  }, [into])

  // A block or connection can disappear while selected (it was removed, or a diagram was loaded).
  // Keep the selection to what still exists.
  useEffect(() => {
    const { selected, select } = useUi.getState()
    const blockIds = new Set(model.nodes.map((node) => node.id))
    const linkIds = new Set(model.edges.map((edge) => edge.id))
    const nodesLeft = selected.nodes.filter((id) => blockIds.has(id))
    const edgesLeft = selected.edges.filter((id) => linkIds.has(id))
    if (nodesLeft.length !== selected.nodes.length || edgesLeft.length !== selected.edges.length) {
      select({ nodes: nodesLeft, edges: edgesLeft }, { keepTab: true })
    }
  }, [model])

  const onNodesChange = useCallback((changes: NodeChangeset<DiagramFlowNode>) => {
    const diagram = useDiagram.getState()
    const ui = useUi.getState()
    const wasGesturing = diagram.gesture !== null
    const moves: Move[] = []
    const resizes: { id: string; size: Size }[] = []
    const removals: string[] = []
    let moveEnded = false

    for (const change of changes) {
      switch (change.type) {
        case 'select':
          ui.setSelected('nodes', change.id, change.selected)
          break
        case 'position':
          if (change.position) moves.push({ id: change.id, ...change.position })
          if (!change.dragging) moveEnded = true
          break
        case 'dimensions':
          if (change.resizing && change.dimensions?.width !== undefined && change.dimensions.height !== undefined) {
            resizes.push({ id: change.id, size: { w: change.dimensions.width, h: change.dimensions.height } })
          }
          break
        case 'remove':
          removals.push(change.id)
          break
      }
    }

    if (moves.length > 0) diagram.gestureMove(moves)
    for (const { id, size } of resizes) diagram.gestureResize(id, size)
    if (removals.length > 0) diagram.removeElements(removals, [])
    // A move that is not part of a drag or a resize (a nudge with the arrow keys) is one step on its own.
    if (moveEnded && !wasGesturing) diagram.endGesture()
  }, [])

  const onEdgesChange = useCallback((changes: EdgeChangeset<LinkFlowEdge>) => {
    const ui = useUi.getState()
    const removals: string[] = []
    for (const change of changes) {
      if (change.type === 'select') ui.setSelected('edges', change.id, change.selected)
      if (change.type === 'remove') removals.push(change.id)
    }
    if (removals.length > 0) useDiagram.getState().removeElements([], removals)
  }, [])

  const onConnect = useCallback<OnConnect>((connection: Connection) => {
    useDiagram.getState().addConnection(connection.source, connection.target)
  }, [])
  // A link dragged from a dot ends on something that can be joined. A note cannot be, and has no dot of its own to end on.
  const isValidConnection = useCallback((connection: { source: string; target: string }) => canJoin(useDiagram.getState().model, connection.source, connection.target), [])

  // A link dragged from a block and let go over empty canvas adds a block right there, joined to it.
  // (A click on the dot never gets here: without a drag the canvas library starts no link. The dot
  // handles its own click.)
  const onConnectEnd = useCallback<OnConnectEnd>(
    (event, connection) => {
      // Let go over a block, the link either went to it or was given up. Only empty canvas opens the box.
      // The block it came from has no link target of its own while the link is being drawn, so the
      // canvas library does not report it: what is under the pointer is looked for by hand.
      const spot = pointerOf(event)
      const overBlock = spot ? document.elementFromPoint(spot.x, spot.y)?.closest('.react-flow__node') : null
      if (!spot || connection.toNode || !connection.fromNode || overBlock) return
      useUi.getState().setQuickAdd({
        x: spot.x,
        y: spot.y,
        query: '',
        // Centred where it was let go.
        placeAt: flow.screenToFlowPosition(spot),
        connectFrom: connection.fromNode.id,
      })
    },
    [flow],
  )

  // A right click selects what it was on, unless it is part of what is already selected, and opens the menu there.
  const openMenu = (event: Pick<MouseEvent, 'clientX' | 'clientY' | 'preventDefault'>, target: 'node' | 'edge' | 'pane', id?: string) => {
    event.preventDefault()
    const ui = useUi.getState()
    // Nothing is changed while presenting, or when the diagram is only looked at.
    if (ui.presenting || ui.viewOnly) return
    if (id && !ui.selected[target === 'node' ? 'nodes' : 'edges'].includes(id)) ui.select({ nodes: target === 'node' ? [id] : [], edges: target === 'edge' ? [id] : [] })
    ui.setContextMenu({ x: event.clientX, y: event.clientY, target })
  }

  // While recording, a click on a block adds it to the open flow as a step. With the connect tool, one click picks
  // where the link starts and the next, on another block, where it ends.
  const onNodeClick = (event: ReactMouseEvent, node: { id: string }) => {
    const ui = useUi.getState()
    // While presenting, a click on a block goes on to the next step, like a click anywhere else on the canvas.
    if (ui.presenting) {
      void stepPresentation('next')
      return
    }
    const thing = useDiagram.getState().model.nodes.find((candidate) => candidate.id === node.id)
    if (!thing) return
    // A note is not part of the story: a scenario is a path through blocks and connections.
    if (ui.recording) {
      if (!isNote(thing)) recordBlock(node.id, event.shiftKey)
      return
    }
    if (ui.tool !== 'connect' || ui.viewOnly) return
    connectClick(node.id)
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

  // The Delete key goes through here. The diagram store does the removing, and the canvas follows it,
  // so this only says what is selected. What the canvas library hands over is not used: it adds
  // whatever is inside a selected group, and whether that goes too is what is then asked.
  const onBeforeDelete = useCallback(async () => {
    const { selected } = useUi.getState()
    requestRemoval(selected.nodes, selected.edges)
    return false
  }, [])

  // The fit of the whole diagram: 80 pixels around it, and more at the foot for what stands there. The canvas's own Fit View
  // button is given it too, for left to itself that button fits with the canvas library's room, 5 per cent, which is less, takes
  // no account of what stands at the foot, and laid the top of a tall diagram under the play pill.
  const fitOptions: FitViewOptions = presenting ? roomFor(WHOLE_VIEW) : { padding: withFootRoom(FIT_ROOM), maxZoom: 1 }
  // Kept stable across re-renders so React Flow's StoreUpdater never clobbers a queued fitView({ nodes }) call.
  const [initialFitOptions, setInitialFitOptions] = useState<FitViewOptions>(() => fitOptions)
  // The library reads these with the blocks, and honours a change of them said after: when the canvas
  // begins or stops being shared with the floating panel, or with a talk, they are said again, and the
  // opening fit reads the room left now. While a zoom is waiting to run — to a block asked for by a
  // link or a search, or to blocks moved apart or dropped in — nothing is said here: the queued fit
  // holds the options it queued with, and this would stand over them. (Skipped once, they stand
  // until the panel or the talk changes again; a resize fits anyway.)
  useEffect(() => {
    const ui = useUi.getState()
    if (ui.focusRequest !== null || ui.showRequest !== null) return
    setInitialFitOptions(presenting ? roomFor(WHOLE_VIEW) : { padding: withFootRoom(FIT_ROOM), maxZoom: 1 })
  }, [panelOpen, presenting])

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
      onDragOver={(event: DragEvent) => {
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
        setOverCanvas(true)
      }}
      onDragLeave={(event: DragEvent) => {
        const leftFor = event.relatedTarget instanceof Node ? event.relatedTarget : null
        if (!event.currentTarget.contains(leftFor)) setOverCanvas(false)
      }}
      onDrop={(event: DragEvent) => {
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
        const size = startSizeOf(useDiagram.getState().model, packs, type)
        const id = useDiagram.getState().addBlock(type, { x: at.x - size.w / 2, y: at.y - size.h / 2 })
        useUi.getState().select({ nodes: [id] })
      }}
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
          {!presenting && <Controls position="bottom-left" showInteractive={false} fitViewOptions={fitOptions} onFitView={followWhole} onZoomIn={leaveWhole} onZoomOut={leaveWhole} />}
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

/** The mask that cuts every connection's line under the words on it, wherever on the canvas it is drawn. It shows nothing itself. */
function LinkWordsCut({ over, words }: { over: Rect | undefined; words: readonly Rect[] }) {
  // A mask lets a line through wherever it is white and cuts it wherever it is black, but only
  // inside its own bounds. So the bounds are the whole diagram, with room to spare.
  if (!over || words.length === 0) return null
  const x = over.x - CUT_MARGIN
  const y = over.y - CUT_MARGIN
  const w = over.w + 2 * CUT_MARGIN
  const h = over.h + 2 * CUT_MARGIN
  return (
    <svg className="canvas__words" aria-hidden="true">
      <defs>
        <mask id={LINK_WORDS} maskUnits="userSpaceOnUse" x={x} y={y} width={w} height={h}>
          <rect x={x} y={y} width={w} height={h} fill="white" />
          {words.map((word, at) => (
            <rect key={at} x={word.x - WORDS_MARGIN} y={word.y - WORDS_MARGIN} width={word.w + 2 * WORDS_MARGIN} height={word.h + 2 * WORDS_MARGIN} fill="black" />
          ))}
        </mask>
      </defs>
    </svg>
  )
}

/** Where a mouse or touch event happened on the screen. */
function pointerOf(event: MouseEvent | TouchEvent): Point | null {
  const spot = 'changedTouches' in event ? event.changedTouches[0] : event
  return spot ? { x: spot.clientX, y: spot.clientY } : null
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

/** Says what a click on the canvas does while recording, and offers the way out. */
function RecordingBanner() {
  const flowId = useUi((state) => state.flowId)
  const recordingContext = useUi((state) => state.recordingContext)
  const diagramName = useDiagrams((state) => state.name)
  const liveFlow = useDiagram((state) => openFlowOf(state.model, flowId))
  const away = recordingContext !== null && recordingContext.stack.length > 0
  const homeFlow = away ? diagramsKept().find((own) => own.id === recordingContext.homeId)?.model.flows?.find((own) => own.id === recordingContext.flowId) : undefined
  return (
    <div className="canvas-banner" role="status">
      <span className="canvas-banner__dot" aria-hidden="true" />
      <span>
        Recording <strong>{away ? (homeFlow?.name ?? recordingContext.homeName) : liveFlow?.name}</strong>
        {away ? <> inside <strong>{diagramName}</strong></> : null}. Click blocks in the order things happen. Hold Shift for a step that happens at the same time as the last.
      </span>
      {away && (
        <button type="button" className="button" onClick={() => void recordBackUp()}>
          Back up
        </button>
      )}
      <button type="button" className="button button--primary" onClick={() => void stopRecording()}>
        Stop recording
      </button>
    </div>
  )
}

/** The way into a presentation: one button on the canvas whenever a flow has something to play. */
function PlayButton() {
  const model = useDiagram((state) => state.model)
  const flowId = useUi((state) => state.flowId)
  const playable = useMemo(() => playableOf(model), [model])
  // The flow open in the Flows tab is the one played, when it has steps.
  const chosen = playable.find((flow) => flow.id === flowId) ?? playable[0]
  if (!chosen) return null

  const label = playable.length === 1 ? `Play "${chosen.name}"` : `Play "${chosen.name}". ${playable.length} flows can be played, and the Flows tab picks another.`
  return (
    <button type="button" className="canvas-play" title={label} aria-label={label} onClick={() => present(chosen.id)}>
      <Play size={16} aria-hidden="true" />
      <span>{chosen.name}</span>
      {playable.length > 1 && <span className="canvas-play__count">{playable.length}</span>}
    </button>
  )
}
