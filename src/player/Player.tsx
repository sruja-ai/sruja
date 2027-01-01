import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, ChevronLeft, ChevronRight, CodeXml, Maximize, Minimize, Network, Pause, Play, RotateCcw } from 'lucide-react'
import type { Model } from '../model/types.ts'
import { stepsOf } from '../model/flows.ts'
import { frameAt, stepHoldMs } from '../model/playback.ts'
import { PLAYER_HOLD_FLOOR_MS } from '../model/scenarioTimeline.ts'
import { plural } from '../model/summary.ts'
import { exampleEmbedCode } from '../io/embed.ts'
import { EmbedCode } from './EmbedCode.tsx'
import { Drawing } from './Drawing.tsx'
import type { playerSource } from './source.ts'
import '@xyflow/react/dist/style.css'
import '../styles/tokens.css'
import '../styles/base.css'
import '../canvas/tools.css'
import '../canvas/nodes.css'
import '../canvas/present.css'
import './player.css'

type Source = Awaited<ReturnType<typeof playerSource>>

// A representative path through each featured system, independent of the selected incident.
const paths = [
  ['rider', 'api', 'match', 'driver'],
  ['dev', 'plan', 'writer', 'review'],
  ['app', 'route', 'primary', 'ledger'],
]

// Keep the introduction readable at normal text size even in a narrow embed.
function SystemMap({ model }: { model: Model }) {
  const names = new Map(model.nodes.map(node => [node.id, node.name]))
  const groups = model.nodes.filter(node => node.type === 'group')
  if (groups.length) {
    const path = paths.find(ids => ids.every((id, i) => !i ||
      model.edges.some(edge => edge.from === ids[i - 1] && edge.to === id)))
    return <div className="system-map">
      {path && <ol className="system-route" aria-label="Example request path">
        {path.map(id => <li key={id}>{names.get(id)}</li>)}
      </ol>}
      {groups.map(group => <section key={group.id}>
        <strong>{group.name}</strong>
        <p>{model.nodes.filter(node => node.parent === group.id).map(node => node.name).join(' · ')}</p>
      </section>)}
    </div>
  }
  return <ul className="system-links">
    {model.edges.map(edge => <li key={edge.id}>
      <span>{names.get(edge.from)}</span><span>→</span><span>{names.get(edge.to)}</span>
    </li>)}
  </ul>
}

export function Player({ drawing, app }: Source) {
  const dialog = useRef<HTMLDialogElement>(null)
  const play = useRef<HTMLButtonElement>(null)
  const diagrams = useMemo(() => new Map([drawing, ...drawing.others].map(item => [item.id, item.model])), [drawing])
  const flows = useMemo(() => drawing.model.flows?.filter(flow => stepsOf(drawing.model, flow).length) ?? [], [drawing])
  const [choice, setChoice] = useState(0)
  const [index, setIndex] = useState(0)
  const [started, setStarted] = useState(false)
  const [playing, setPlaying] = useState(false)
  const open = new URL(app)
  const example = open.searchParams.get('example')
  const walkthrough = Boolean(example?.startsWith('learn-') || example?.startsWith('system-'))
  const [overview, setOverview] = useState(false)
  const preview = walkthrough && !started
  const position = preview ? 0 : index + 1
  const [fullscreen, setFullscreen] = useState(false)
  const flow = flows[choice]
  const count = flow ? stepsOf(drawing.model, flow).length : 0
  const frame = useMemo(() => flow && frameAt(drawing.id, diagrams, flow, index), [drawing, diagrams, flow, index])
  const model = diagrams.get(frame?.diagramId ?? drawing.id) ?? drawing.model
  const done = index === count - 1
  if (example?.startsWith('system-') && flow && flows[0]) {
    const suffix = example.endsWith('-changed') ? '-changed' : ''
    const prefix = example.slice(0, -flows[0].id.length - suffix.length)
    open.searchParams.set('example', prefix + flow.id + suffix)
  }

  useEffect(() => {
    if (!playing || !frame) return
    const timer = setTimeout(() => {
      if (done) setPlaying(false)
      else setIndex(i => i + 1)
    }, stepHoldMs(frame, PLAYER_HOLD_FLOOR_MS))
    return () => clearTimeout(timer)
  }, [frame, done, playing])
  useEffect(() => {
    const resize = () => setFullscreen(Boolean(document.fullscreenElement))
    const hide = () => { if (document.hidden) setPlaying(false) }
    document.addEventListener('fullscreenchange', resize)
    document.addEventListener('visibilitychange', hide)
    return () => {
      document.removeEventListener('fullscreenchange', resize)
      document.removeEventListener('visibilitychange', hide)
    }
  }, [])
  function seek(step: number) {
    setPlaying(false)
    setOverview(false)
    setStarted(step >= 0)
    setIndex(Math.max(0, Math.min(count - 1, step)))
  }
  function toggle() {
    setStarted(true)
    if (!playing && done) setIndex(0)
    setOverview(false)
    setPlaying(!playing)
  }
  const action = playing ? 'Pause' : started && done ? 'Replay' : 'Play'
  const Action = playing ? Pause : started && done ? RotateCcw : Play
  const travel = frame?.travelling[0]
  const edge = model.edges.find(item => item.id === travel?.edge)
  const ends = edge && [edge.from, edge.to].map(id => model.nodes.find(node => node.id === id)?.name)
  const scene = frame?.step?.scene
  const heading = scene?.heading || scene?.purpose
  const route = ends && (travel?.back ? ends.reverse() : ends).join(' → ')
  return <main className="player" aria-label="Sruja diagram player" tabIndex={0} onKeyDown={event => {
    if (!flow || !(event.target instanceof HTMLElement) || event.target.closest('select, input, a, dialog')) return
    if (event.key === ' ' && event.target.closest('button')) return
    if (event.key === ' ') toggle()
    else if (event.key === 'ArrowRight') seek(position)
    else if (event.key === 'ArrowLeft' && !preview) seek(index - 1)
    else return
    event.preventDefault()
  }}>
    <header>
      {flows.length > 1 ? <select name="scenario" aria-label="Choose a scenario" value={choice} onChange={event => {
        setChoice(Number(event.target.value))
        seek(walkthrough ? 0 : -1)
      }}>{flows.map((item, i) => <option key={item.id} value={i}>{item.name}</option>)}</select>
        : <strong>{flow?.name || drawing.name || 'Diagram'}</strong>}
      <a href={open.href} target="_blank" rel="noopener noreferrer">Open in Sruja <ArrowUpRight size={16} /></a>
    </header>
    <section className="drawing" aria-label="Architecture diagram">
      {preview && !overview
        ? <SystemMap model={drawing.model} />
        : <Drawing example={walkthrough} model={model} frame={frame} overview={overview} moving={playing} />}
    </section>
    <footer>
      {flow && <>
        <div className="caption" aria-live="polite" aria-atomic="true">
          {preview ? <><strong>System overview</strong>Press Play to follow “{flow.name}” in {plural(count, 'step')}.</> :
            !started ? <><strong>{flow.name} · {plural(count, 'step')}</strong>{heading ? [heading, frame?.caption].filter(Boolean).join(' · ') : frame?.caption || route}</> :
            <><strong>{heading || route || frame?.actor || flow.name}</strong>{frame?.caption || (!scene && edge?.label)}</>}
        </div>
        <input name="player-step" type="range" aria-label="Step" min={walkthrough ? 0 : 1} max={count} value={position} aria-valuetext={preview ? 'System overview' : undefined} onChange={event => seek(Number(event.target.value) - 1)} />
      </>}
      <div className="controls">
        {flow && <>
          <button ref={play} className="primary" aria-label={action} onClick={toggle}><Action size={18} /><span>{action}</span></button>
          <button aria-label="Previous step" disabled={preview || (!walkthrough && index === 0)} onClick={() => seek(index - 1)}><ChevronLeft /></button>
          <span>{position} / {count}</span>
          <button aria-label="Next step" disabled={done && !preview} onClick={() => seek(position)}><ChevronRight /></button>
          <button aria-label="Show whole diagram" title="Show whole diagram" aria-pressed={overview} onClick={() => {
            setPlaying(false)
            setOverview(!overview)
          }}><Network size={18} /></button>
        </>}
        {example && <button title="Embed this example" aria-label="Embed this example" onClick={() => {
          setPlaying(false)
          dialog.current?.showModal()
        }}><CodeXml size={18} /></button>}
        {document.fullscreenEnabled && <button title={fullscreen ? 'Exit fullscreen' : 'Fullscreen'} aria-label={fullscreen ? 'Exit fullscreen' : 'Fullscreen'} onClick={() => {
          if (fullscreen) void document.exitFullscreen()
          else void document.documentElement.requestFullscreen()
        }}>{fullscreen ? <Minimize size={18} /> : <Maximize size={18} />}</button>}
      </div>
    </footer>
    {example && <dialog ref={dialog} aria-label="Embed this example">
      <strong>Embed this example</strong>
      <p>Paste this HTML into your page to show the same interactive drawing.</p>
      <EmbedCode key={open.href} code={exampleEmbedCode(open)} />
      <button onClick={() => dialog.current?.close()}>Close</button>
    </dialog>}
  </main>
}
