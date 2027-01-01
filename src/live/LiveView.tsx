import { EditLive, type Edit } from './EditLive.tsx'
import type { ReactNode } from 'react'
import { moveBlocks } from '../model/ops.ts'
import type { ViewerList } from '../io/liveSession.ts'
import { Viewers } from './Viewers.tsx'
import { LiveCanvas, LiveNode, LiveEdge } from './LiveCanvas.tsx'
import { LinkWords } from '../canvas/edges/linkWords.ts'
import { LinkWordsCut } from '../canvas/LinkWordsCut.tsx'
import { toFlowNodes, toFlowEdges } from '../canvas/toFlow.ts'
import { routesOf } from '../canvas/routing.ts'
import { severityLabel } from '../rules/severity.ts'
import { typeLabel } from '../packs/resolve.ts'
import '../panels/inspector.css'
import { Background, Controls, ReactFlow, ReactFlowProvider, useReactFlow, useViewportStore, getViewportForBounds } from '@xyflow/react'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { absoluteOf, boundsOf, isGroup, rectOf, storedOf } from '../model/groups.ts'
import type { Model } from '../model/types.ts'
import { packsOfModel } from '../packs/appRegistry.ts'
import { runRules } from '../rules/engine.ts'

const liveNodeTypes = { block: LiveNode, group: LiveNode, note: LiveNode }
const liveEdgeTypes = { flow: LiveEdge }

type Props = { preventExit?: boolean; edit?: Edit; actions?: ReactNode; exit?: string; owner: boolean; viewers: ViewerList | null | undefined; model: Model | null; version: number; status: string; leave(): void }

export function LiveView({ viewers, model, status, version, leave, edit, actions, exit, owner, preventExit }: Props) {
  const [inspect, setInspect] = useState(true)
  const workspace = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const app = workspace.current?.closest('.app')
    const editor = app?.querySelector<HTMLElement>('.app__canvas')
    if (!app || !editor) return
    app.setAttribute('data-viewing-live', '')
    editor.inert = true
    workspace.current?.focus()
    return () => {
      app.removeAttribute('data-viewing-live')
      editor.inert = false
      editor.focus({ preventScroll: true })
    }
  }, [])
  return (
    <main className="live-view" aria-label="Live view" tabIndex={-1} ref={workspace} data-inspect={inspect}>
      <header className="live-view__top">
        <img src={import.meta.env.BASE_URL + 'favicon.svg'} width="22" height="22" alt="Sruja" />
        <span role="status">{status} · {edit ? 'Editing live' : 'Read only'}</span>
        {actions}
        {model && <Viewers list={viewers} />}
        {model && <button className="button" aria-expanded={inspect} onClick={() => setInspect(!inspect)}>
          {inspect ? 'Hide inspector' : 'Show inspector'}
        </button>}
        <button className="button" disabled={preventExit} onClick={leave}>{exit ?? 'Leave live view'}</button>
      </header>
      {model && <ReactFlowProvider><Drawing model={model} edit={edit} /></ReactFlowProvider>}
      {inspect && <p>{owner ? 'Review changes before keeping them in your copy.' : 'Leave to return to your copy.'} Discussion and approvals stay on published version {version}.</p>}
    </main>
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
    const hasContents = model.nodes.some(node => !isGroup(node))
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity
    for (const node of model.nodes) {
      const { x, y } = absoluteOf(model, node.id)
      const { w, h } = storedOf(model, node.id)
      // Keep the reader's pan and zoom during edits while a block remains on screen.
      if (!resized && (!hasContents || !isGroup(node)) &&
          x * view.zoom + view.x < width && (x + w) * view.zoom + view.x > 0 &&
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

function Drawing({ model, edit }: { model: Model; edit?: Edit }) {
  const [pick, setPick] = useState('')
  const titles = new Map(model.nodes.map(node => [node.id, node.name || node.type]))
  for (const edge of model.edges) titles.set(edge.id, edge.label || [titles.get(edge.from), titles.get(edge.to)].join(' → '))
  const selected = [...model.nodes, ...model.edges].find(item => item.id === pick)
  const [review, setReview] = useState(true)
  const packs = useMemo(() => packsOfModel(model), [model])
  const findings = useMemo(() => runRules(model, packs), [model, packs])
  const visible = selected ? findings.filter(row => row.targetId === pick) : findings
  const selection = new Set([pick])
  const nodes = toFlowNodes(model, selection, findings, {}, packs)
  const routes = useMemo(() => routesOf(model, new Set(findings.map(row => row.targetId)), packs), [model, packs, findings])
  const edges = toFlowEdges(model, selection, {}, routes, findings)
  const words = edges.flatMap(edge => edge.data?.route?.label ?? [])
  const over = useMemo(() => boundsOf(model.nodes.map(node => rectOf(model, node.id))), [model])
  const maskId = 'live-link-words'
  const choose = (id: string) => {
    setPick(id)
    setReview(!id)
  }
  return <>
    <div className="live-view__canvas">
      {nodes.length === 0 ? <p>Waiting for the first block…</p> :
        <LiveCanvas model={model} packs={packs}>
          <LinkWords.Provider value={words.length ? maskId : null}>
            <ReactFlow id="live-view" nodes={nodes} edges={edges} nodeTypes={liveNodeTypes} edgeTypes={liveEdgeTypes} minZoom={0.001} maxZoom={3}
              nodesDraggable={!!edit}
              onNodeDrag={(_, node) => {
                if (edit) edit(model, moveBlocks(model, [{ id: node.id, ...node.position }]))
              }}
              onNodeDragStop={(_, node) => {
                if (edit) edit(model, moveBlocks(model, [{ id: node.id, ...node.position }]))
              }} nodesConnectable={false} edgesReconnectable={false}
              deleteKeyCode={null} onPaneClick={() => choose('')}
              onNodeClick={(_, node) => choose(node.id)} onEdgeClick={(_, edge) => choose(edge.id)}>
              <FrameDrawing model={model} />
              <Background gap={24} size={1.25} color="var(--grid-dot)" />
              <Controls showInteractive={false} />
            </ReactFlow>
          </LinkWords.Provider>
          <LinkWordsCut over={over} words={words} id={maskId} />
        </LiveCanvas>}
    </div>
    <aside className="inspector live-view__details" aria-label="Live details">
      <div className="inspector__head">
        <div className="tabs quiet-scroll">
          <button className={review ? 'tab is-active' : 'tab'} aria-pressed={review} onClick={() => setReview(true)}>
            Review <span className="tab__badge">{visible.length}</span>
          </button>
          <button className={review ? 'tab' : 'tab is-active'} aria-pressed={!review} onClick={() => setReview(false)}>Properties</button>
        </div>
      </div>
      <div className="inspector__body quiet-scroll">
        <label>Inspect <select name="live-inspect" className="text-input" value={selected?.id ?? ''} onChange={event => choose(event.target.value)}>
          <option value="">Whole drawing</option>
          {[...titles].map(([id, title]) => <option key={id} value={id}>{title}</option>)}
        </select></label>
        {edit && <EditLive key={pick} model={model} edit={edit} pick={pick} choose={choose} />}
        {review ? <>
          {!visible.length && <p>No live findings for this selection.</p>}
          {visible.map(row => <details className={'finding is-' + row.severity} key={JSON.stringify([row.ruleId, row.targetId, row.question])}>
            <summary className="finding__main">
              <span className="finding__top">
                <span className="finding__severity">{severityLabel(row.severity)}</span>
                <span className="finding__target">{titles.get(row.targetId)}</span>
              </span>
              <span className="finding__question">{row.question}</span>
            </summary>
            <p>{row.why}</p>
            {titles.has(row.targetId) && <button className="button" onClick={() => choose(row.targetId)}>Show properties</button>}
          </details>)}
        </> : selected ? <>
          <h3>{titles.get(pick)}</h3>
          <p>{'type' in selected ? typeLabel(packs, selected.type) : 'Connection'}</p>
          {'notes' in selected && selected.notes && <p>{selected.notes}</p>}
          <dl>{Object.entries(selected.props).map(([key, value]) =>
            <div key={key}><dt>{key}</dt><dd>{typeof value === 'object' ? JSON.stringify(value) : String(value)}</dd></div>)}</dl>
        </> : <p>Select a block or connection to inspect its properties.</p>}
      </div>
    </aside>
  </>
}
