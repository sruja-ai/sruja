import { Background, ReactFlow, getViewportForBounds, useReactFlow, useViewportStore } from '@xyflow/react'
import { useLayoutEffect, useMemo, useState } from 'react'
import { LiveCanvas, LiveEdge, LiveNode } from '../live/LiveCanvas.tsx'
import { LinkWords } from '../canvas/edges/linkWords.ts'
import { LinkWordsCut } from '../canvas/LinkWordsCut.tsx'
import { toFlowNodes, toFlowEdges } from '../canvas/toFlow.ts'
import { routesOf } from '../canvas/routing.ts'
import { boundsOf, rectOf, type Rect } from '../model/groups.ts'
import type { Model } from '../model/types.ts'
import { packsOfModel } from '../packs/appRegistry.ts'
import { phoneExchange } from './focus.ts'
import { spotOf, type Frame } from '../model/playback.ts'

const nodeTypes = { block: LiveNode, group: LiveNode, note: LiveNode }
const edgeTypes = { flow: LiveEdge }
const empty = new Set<string>()

function Camera({ bounds }: { bounds: Rect }) {
  const width = useViewportStore(state => state.width)
  const height = useViewportStore(state => state.height)
  const view = useReactFlow()
  useLayoutEffect(() => {
    if (!view.viewportInitialized || !width || !height) return
    const box = { ...bounds, width: bounds.w, height: bounds.h }
    void view.setViewport(getViewportForBounds(box, width, height, 0.001, 1.35, '10%'))
  }, [bounds, width, height, view])
  return null
}

export function Drawing({ model: original, frame, moving, overview, example }: { example: boolean; model: Model; frame: Frame | undefined; moving: boolean; overview: boolean }) {
  const [narrow, setNarrow] = useState(() => matchMedia('(max-width: 600px)').matches)
  useLayoutEffect(() => {
    const query = matchMedia('(max-width: 600px)')
    const resize = () => setNarrow(query.matches)
    query.addEventListener('change', resize)
    return () => query.removeEventListener('change', resize)
  }, [])
  const model = useMemo(() => example && narrow && !overview && frame ? phoneExchange(original, frame) : original,
    [example, narrow, overview, frame, original])
  const packs = useMemo(() => packsOfModel(model), [model])
  const routes = useMemo(() => routesOf(model, empty, packs), [model, packs])
  const spot = frame && !overview ? spotOf(model, frame) : undefined
  const nodes = toFlowNodes(model, empty, [], { ...spot, dimmed: spot?.dimmedBlocks }, packs)
  const edges = toFlowEdges(model, empty, { ...spot, dimmed: spot?.dimmedLinks, playing: moving ? String(frame?.index) : null }, routes, [])
  const words = edges.flatMap(edge => edge.data?.route?.label ?? [])
  const over = useMemo(() => boundsOf(model.nodes.map(node => rectOf(model, node.id))), [model])
  const focus = useMemo(() => {
    if (!frame || frame.whole || overview || model !== original) return over
    return boundsOf([...frame.lit, ...frame.down].map(id => rectOf(model, id))) ?? over
  }, [model, original, frame, over, overview])
  if (!focus) return <p>This diagram is empty.</p>
  return <LiveCanvas model={model} packs={packs}>
    <LinkWords.Provider value={words.length ? 'player-words' : null}>
      <ReactFlow id="player" nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} minZoom={0.001} maxZoom={3}
        nodesDraggable={false} nodesConnectable={false} edgesReconnectable={false} elementsSelectable={false}
        nodesFocusable={false} edgesFocusable={false} deleteKeyCode={null} zoomOnScroll={false} preventScrolling={false}
        panOnDrag={overview || !frame} zoomOnDoubleClick={false}>
        <Camera bounds={focus} />
        <Background gap={24} size={1.25} color="var(--grid-dot)" />
      </ReactFlow>
    </LinkWords.Provider>
    <LinkWordsCut over={over} words={words} id="player-words" />
  </LiveCanvas>
}
