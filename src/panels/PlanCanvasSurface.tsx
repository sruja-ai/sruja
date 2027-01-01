import { useMemo, useState } from 'react'
import { Background, NodeResizeControl, ReactFlow, type NodeProps, type NodeChangeset } from '@xyflow/react'
import { LiveCanvas, LiveEdge, LiveNode } from '../live/LiveCanvas.tsx'
import { LinkWords } from '../canvas/edges/linkWords.ts'
import { LinkWordsCut } from '../canvas/LinkWordsCut.tsx'
import { routesOf } from '../canvas/routing.ts'
import { toFlowEdges, toFlowNodes, type DiagramFlowNode, type LinkFlowEdge } from '../canvas/toFlow.ts'
import { absoluteOf, boundsOf, canJoin, rectOf } from '../model/groups.ts'
import { packsOfModel } from '../packs/appRegistry.ts'
import type { Model } from '../model/types.ts'
import { canvasMove, canvasResize } from './planCanvasOps.ts'

function EditableNode(props: NodeProps<DiagramFlowNode>) {
  return <>
    <LiveNode {...props} />
    {props.selected && props.draggable && <NodeResizeControl position="bottom-right" minWidth={80} minHeight={48} />}
  </>
}
const nodeTypes = { block: EditableNode, group: EditableNode, note: EditableNode }
const edgeTypes = { flow: LiveEdge }

type Props = {
  model: Model
  selected: string[]
  select(ids: string[]): void
  change(value: Model): void
  connect(from: string, to: string): void
  add(point: { x: number; y: number }): void
}

/** Keep temporary pointer movement out of undo history. The account canvas uses
 * the standalone renderers, which never consult the Library's selected diagram. */
export function PlanCanvasSurface({ model, selected, select, change, connect, add }: Props) {
  const [preview, setPreview] = useState<Model>()
  const shown = preview ?? model
  const packs = useMemo(() => packsOfModel(shown), [shown])
  const selection = new Set(selected)
  const nodes = toFlowNodes(shown, selection, [], {}, packs).map(node => {
    // Render in world coordinates, including children of nested groups.
    const { parentId, ...rest } = node
    return parentId ? { ...rest, position: absoluteOf(shown, node.id) } : rest
  })
  const routes = useMemo(() => routesOf(shown, new Set(), packs), [shown, packs])
  const edges = toFlowEdges(shown, selection, {}, routes)
  const words = edges.flatMap(edge => edge.data?.route?.label ?? [])
  const over = boundsOf(shown.nodes.map(node => rectOf(shown, node.id)))
  const mask = 'account-plan-words'
  function move(batch: NodeChangeset<DiagramFlowNode>) {
    const changes = [...batch]
    const moves = changes.flatMap(row => row.type === 'position' && row.position
      ? [{ id: row.id, x: Math.round(row.position.x), y: Math.round(row.position.y) }] : [])
    const sizes = changes.flatMap(row => row.type === 'dimensions' && row.dimensions?.width !== undefined && row.dimensions.height !== undefined && row.resizing !== undefined
      ? [{ id: row.id, width: row.dimensions.width, height: row.dimensions.height }] : [])
    if (!moves.length && !sizes.length) return
    const dragging = changes.some(row => (row.type === 'position' && row.dragging) || (row.type === 'dimensions' && row.resizing))
    let next = sizes.reduce((result, size) => canvasResize(result, size.id, Math.round(size.width), Math.round(size.height)), model)
    if (moves.length) next = canvasMove(next, moves, !dragging)
    if (dragging) setPreview(next)
    else {
      setPreview(undefined)
      change(next)
    }
  }
  return <LiveCanvas model={shown} packs={packs}>
    <LinkWords.Provider value={words.length ? mask : null}>
      <ReactFlow<DiagramFlowNode, LinkFlowEdge> id="plan-canvas" nodes={nodes} edges={edges}
        nodeTypes={nodeTypes} edgeTypes={edgeTypes} fitView fitViewOptions={{ padding: 24, maxZoom: 1.1 }}
        minZoom={0.01} maxZoom={4} deleteKeyCode={null} edgesReconnectable={false}
        onNodesChange={move} onNodeClick={(event, node) => {
          if (event.shiftKey) select(selection.has(node.id) ? selected.filter(id => id !== node.id) : [...selected, node.id])
          else select([node.id])
        }}
        onNodeDragStart={(_, node) => { if (!selection.has(node.id)) select([node.id]) }}
        onEdgeClick={(_, edge) => select([edge.id])} onPaneClick={() => select([])}
        isValidConnection={link => canJoin(model, link.source, link.target)}
        onConnect={link => connect(link.source, link.target)}
        onPaneContextMenu={event => event.preventDefault()}
        onDragOver={event => { event.preventDefault(); event.dataTransfer.dropEffect = 'copy' }}
        onDrop={event => {
          event.preventDefault()
          if (event.dataTransfer.types.includes('application/x-sruja-plan-block')) add({ x: event.clientX, y: event.clientY })
        }}>
        <Background gap={20} color="var(--line)" />
      </ReactFlow>
    </LinkWords.Provider>
    <LinkWordsCut over={over} words={words} id={mask} />
  </LiveCanvas>
}
