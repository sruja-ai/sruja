import { Background, Controls, MarkerType, Position, ReactFlow, ReactFlowProvider, useReactFlow, useViewportStore, getViewportForBounds } from '@xyflow/react'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { absoluteOf, storedOf } from '../model/groups.ts'
import type { Model } from '../model/types.ts'
import { packsOfModel } from '../packs/appRegistry.ts'
import { runRules } from '../rules/engine.ts'

type Props = { model: Model | null; version: number; status: string; leave(): void }

export function LiveView({ model, status, version, leave }: Props) {
  const [inspect, setInspect] = useState(true)
  return (
    <div className="live-view" data-inspect={inspect}>
      <div className="live-view__top">
        <span role="status">{status} · Read only</span>
        {model && <button className="button" aria-expanded={inspect} onClick={() => setInspect(!inspect)}>
          {inspect ? 'Hide inspector' : 'Show inspector'}
        </button>}
        <button className="button" onClick={leave}>Leave live view</button>
      </div>
      {model && <ReactFlowProvider><Drawing model={model} /></ReactFlowProvider>}
      {inspect && <p>Leave to return to your copy. Discussion and approvals stay on published version {version}.</p>}
    </div>
  )
}

// One-time fitView misses later snapshots and changes to the reader's available space.
// Use model coordinates so fitting also works before the first DOM measurement of a node.
function FrameDrawing({ model }: { model: Model }) {
  const width = useViewportStore(state => state.width)
  const height = useViewportStore(state => state.height)
  const flow = useReactFlow()
  const last = useRef({ width: 0, height: 0 })
  useLayoutEffect(() => {
    if (!flow.viewportInitialized || !width || !height || !model.nodes.length) return
    const resized = width !== last.current.width || height !== last.current.height
    last.current = { width, height }
    const view = flow.getViewport()
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity
    for (const node of model.nodes) {
      const { x, y } = absoluteOf(model, node.id)
      const { w, h } = storedOf(model, node.id)
      // Keep the reader's pan and zoom during edits while a block remains on screen.
      if (!resized && x * view.zoom + view.x < width && (x + w) * view.zoom + view.x > 0 &&
          y * view.zoom + view.y < height && (y + h) * view.zoom + view.y > 0) return
      left = Math.min(left, x)
      top = Math.min(top, y)
      right = Math.max(right, x + w)
      bottom = Math.max(bottom, y + h)
    }
    const bounds = { x: left, y: top, width: right - left, height: bottom - top }
    void flow.setViewport(getViewportForBounds(bounds, width, height, 0.001, 1.25, '8%'))
  }, [flow, width, height, model])
  return null
}

function Drawing({ model }: { model: Model }) {
  const [pick, setPick] = useState('')
  const titles = new Map(model.nodes.map(node => [node.id, node.name || node.type]))
  for (const edge of model.edges) titles.set(edge.id, edge.label || [titles.get(edge.from), titles.get(edge.to)].join(' → '))
  const selected = [...model.nodes, ...model.edges].find(item => item.id === pick)
  const findings = useMemo(() => runRules(model, packsOfModel(model)), [model])
  const visible = selected ? findings.filter(row => row.targetId === pick) : findings
  const nodes = model.nodes.map(node => {
    const { w, h } = storedOf(model, node.id)
    return {
      id: node.id, position: absoluteOf(model, node.id), data: { label: <><small>{node.type}</small>{node.name}</> },
      sourcePosition: Position.Right, targetPosition: Position.Left, selected: pick === node.id,
      style: { width: w, height: h }, className: node.type === 'group' ? 'live-group' : 'live-block',
    }
  })
  const edges = model.edges.map(edge => ({
    id: edge.id, source: edge.from, target: edge.to, label: edge.label, selected: pick === edge.id,
    markerEnd: { type: MarkerType.ArrowClosed }, interactionWidth: 24,
  }))
  return <>
    <div className="live-view__canvas">
      {nodes.length === 0 ? <p>Waiting for the first block…</p> :
        <ReactFlow nodes={nodes} edges={edges} minZoom={0.001} maxZoom={3}
          nodesDraggable={false} nodesConnectable={false} edgesReconnectable={false}
          deleteKeyCode={null} onPaneClick={() => setPick('')}
          onNodeClick={(_, node) => setPick(node.id)} onEdgeClick={(_, edge) => setPick(edge.id)}>
          <FrameDrawing model={model} />
          <Background />
          <Controls showInteractive={false} />
        </ReactFlow>}
    </div>
    <div className="live-view__details">
      <label>Inspect <select name="live-inspect" className="text-input" value={selected?.id ?? ''} onChange={event => setPick(event.target.value)}>
        <option value="">Whole drawing</option>
        {[...titles].map(([id, title]) => <option key={id} value={id}>{title}</option>)}
      </select></label>
      {selected && <>
        {'notes' in selected && selected.notes && <p>{selected.notes}</p>}
        <dl>{Object.entries(selected.props).map(([key, value]) =>
          <div key={key}><dt>{key}</dt><dd>{typeof value === 'object' ? JSON.stringify(value) : String(value)}</dd></div>)}</dl>
      </>}
      <strong>Live findings ({visible.length})</strong>
      {visible.map(row => <details key={JSON.stringify([row.ruleId, row.targetId, row.question])}>
        <summary>{titles.get(row.targetId)} · {row.question}</summary><p>{row.why}</p>
      </details>)}
    </div>
  </>
}
