import { Background, Controls, MarkerType, Position, ReactFlow, ReactFlowProvider } from '@xyflow/react'
import { useMemo, useState } from 'react'
import { absoluteOf, storedOf } from '../model/groups.ts'
import type { Model } from '../model/types.ts'
import { packsOfModel } from '../packs/appRegistry.ts'
import { runRules } from '../rules/engine.ts'

type Props = { model: Model | null; version: number; status: string; leave(): void }

export function LiveView({ model, status, version, leave }: Props) {
  return (
    <div className="live-view">
      <div className="live-view__top">
        <span role="status">{status} · Read only</span>
        <button className="button" onClick={leave}>Leave live view</button>
      </div>
      {model && <ReactFlowProvider><Drawing model={model} /></ReactFlowProvider>}
      <p>Leave to return to your copy. Discussion and approvals stay on published version {version}.</p>
    </div>
  )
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
        <ReactFlow nodes={nodes} edges={edges} fitView minZoom={0.05} maxZoom={3}
          nodesDraggable={false} nodesConnectable={false} edgesReconnectable={false}
          deleteKeyCode={null} onPaneClick={() => setPick('')}
          onNodeClick={(_, node) => setPick(node.id)} onEdgeClick={(_, edge) => setPick(edge.id)}>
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
