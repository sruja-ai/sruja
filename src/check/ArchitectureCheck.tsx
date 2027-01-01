import { useEffect, useRef, useState } from 'react'
import sample from '../io/deployed/samples/compose-nginx-flask-mongo.yaml?raw'
import type { EditorDraft } from '../mcp/draftView.ts'
import type { Analysis } from './analyze.ts'
import { deploymentDiagram } from './diagram.ts'
import { architectureIssues, finding, summary } from './finding.ts'
import { CheckError, localFile, lookup } from './github.ts'
import { scan } from './scan.ts'
// The check page mounts no app, so the token sheets the app imports are asked for here: the page takes the
// editor's theme with them, instead of a look of its own written by hand.
import '../styles/tokens.css'
import '../styles/base.css'
import './check.css'

type Props = { explore: (draft: EditorDraft) => void }
type Folders = { base: string; folders: string[] }

export function ArchitectureCheck({ explore }: Props) {
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [folders, setFolders] = useState<Folders>()
  const [error, setError] = useState('')
  const [result, setResult] = useState<{ data: Analysis; source: string }>()
  const file = useRef<HTMLInputElement>(null)
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => {
    document.title = 'Architecture Check · Sruja'
    return () => { document.title = 'Sruja' }
  }, [])

  async function run(value: string | File | null) {
    if (busy) return
    setBusy(true)
    setFolders(undefined)
    setError('')
    try {
      const item = value === null ? { source: 'Sample · nginx-flask-mongo', text: sample }
        : typeof value === 'string' ? await lookup(value, AbortSignal.timeout(12000)) : await localFile(value)
      if ('folders' in item) {
        setFolders(item)
        return
      }
      const data = await scan(item.text, typeof value !== 'string')
      setResult({ source: item.source, data })
      setInput('')
    } catch (e) {
      setError(e instanceof CheckError ? e.message : 'Could not read this source. Check your connection or choose a local deployment file.')
    } finally {
      setBusy(false)
    }
  }

  function reset() {
    setResult(undefined)
    setFolders(undefined)
    setError('')
    requestAnimationFrame(() => field.current?.focus())
  }

  return <main className="architecture-check" onDragOver={event => event.preventDefault()} onDrop={event => {
    event.preventDefault()
    if (result || busy) return
    const files = event.dataTransfer.files
    if (files.length === 1) void run(files[0]!)
    else setError('Drop one deployment file at a time.')
  }} onKeyDown={event => { if (event.key === 'Escape' && !busy && !result) reset() }}>
    <header><a href="./"><img width="28" height="28" src="./favicon.svg" alt="" /> Sruja</a>
      {result ? <button onClick={reset}>Check another</button> : <a href="./">Open editor →</a>}
    </header>
    {result ? <Result {...result} explore={explore} /> : <section>
      <strong className="ac-kicker">Architecture Check</strong>
      <h1>What depends on<br />your next change?</h1>
      <p>Trace a deployment path and find a risk to test before you ship. No sign-in required.</p>
      <div className="ac-card">
        <form onSubmit={event => { event.preventDefault(); void run(input) }}>
          <label htmlFor="ac-url">Public GitHub repository, folder or Compose file</label>
          <div className="ac-row">
            <input ref={field} id="ac-url" required autoComplete="off" spellCheck={false} placeholder="github.com/owner/repo" value={input}
              disabled={busy} onChange={event => { setInput(event.target.value); setFolders(undefined); setError('') }} />
            <button className="ac-primary" disabled={busy}>Check architecture</button>
          </div>
        </form>
        <small>Looks for Compose in this folder or the repository’s docker folder. Only public paths go to GitHub.</small>
        {folders && <label>No standard Compose file here. Pick a folder or paste a file link.
          <select id="ac-folder" value="" disabled={busy} onChange={event => {
            const link = folders.base + event.target.value
            setInput(link)
            void run(link)
          }}><option disabled value="">Choose folder</option>{folders.folders.map(name => <option key={name}>{name}</option>)}</select>
        </label>}
        {error && <p role="alert">{error}</p>}
        {busy && <p role="status">Checking deployment…</p>}
        <input id="ac-file" hidden type="file" ref={file} accept=".yml,.yaml" onChange={event => {
          const selected = event.target.files?.[0]
          if (selected) void run(selected)
          event.target.value = ''
        }} />
        <button className="ac-drop" disabled={busy} onClick={() => file.current?.click()}>
          <b>↑ &nbsp; Drop a file or browse</b>
          <small>Compose or Kubernetes YAML · Up to 128 KiB · Stays on this device</small>
        </button>
      </div>
      <button className="ac-sample" disabled={busy} onClick={() => void run(null)}>Try a sample &nbsp; · &nbsp; web → backend → mongo</button>
    </section>}
  </main>
}

function Result({ data, source, explore }: Props & { data: Analysis; source: string }) {
  const [target, setTarget] = useState(data.targets[0]!)
  const [pathIndex, setPathIndex] = useState(0)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [])
  const steps = target.paths[pathIndex]?.steps ?? []
  const labels = steps.slice(0, -1).map(step => data.model.edges.find(edge => edge.id === step.edgeId)!.label!)
  const { title, why, next } = finding(labels, steps.map(step => step.name))
  const issues = architectureIssues(data.model)
  const [opening, setOpening] = useState(false)
  async function openDiagram() {
    setOpening(true)
    const model = await deploymentDiagram(data.model, window.innerWidth < 700)
    if (!heading.current) return
    explore({
      title: source,
      model,
      view: ({ panelsChosen }) => ({
        tab: 'review', panelOpen: true, overview: false,
        ...(!panelsChosen.palette && { paletteOpen: false }),
      }),
      deploymentResult: {
        target: { id: target.id, name: target.name }, steps, labels,
        result: steps.length ? { title, why, next } : undefined,
      },
    })
  }
  function select(id: string) {
    setTarget(data.targets.find(t => t.id === id)!)
    setPathIndex(0)
  }
  return <section className="ac-result">
    <strong className="ac-kicker">{data.format} · {data.targets.length} components</strong>
    <small>{source}</small>
    <h1 ref={heading} tabIndex={-1}>What if {target.name} changes?</h1>
    <div className="ac-row">
      <label>Change target<select id="ac-target" disabled={opening} value={target.id} onChange={e => select(e.target.value)}>
        {data.targets.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
      </select></label>
      {!!steps.length && <label>Dependent ({target.paths.length})<select id="ac-path" disabled={opening} value={pathIndex} onChange={e => setPathIndex(Number(e.target.value))}>
        {target.paths.map((path, index) => <option key={index} value={index}>{path.steps[0]!.name}</option>)}
      </select></label>}
    </div>
    <div className="ac-card" aria-live="polite">
      {steps.length ? <>
        <div className="ac-path">{steps.map((step, i) => <button key={step.blockId} aria-pressed={step.blockId === target.id}
          onClick={() => select(step.blockId)}>{i > 0 && '→ '}{step.name}</button>)}</div>
        <h2>{title}</h2><p>{why}</p>
        <h2>Evidence</h2>
        {labels.map((label, i) => <div key={i}>{steps[i]!.name} → {steps[i + 1]!.name} <code>{label}</code></div>)}
        <small>Arrows point to dependencies. Startup order and configured addresses cannot establish runtime traffic or outages.</small>
        <div className="ac-next"><h2>Next check</h2>{next}</div>
      </> : <>
        <h2>No dependent found in this file</h2>
        <p>Other services may still rely on {target.name}. Check clients in other deployments and compare their configured endpoints before changing it.</p>
      </>}
      {issues.map(issue => <p key={issue.id + issue.title}><b>{issue.title}</b> · {issue.detail}</p>)}
      {target.cycle && <p>A cycle touches this path. Check startup order in both directions.</p>}
      {!!data.optional.length && <p><b>Optional or profile-only, excluded</b> · {data.optional.join(', ')}</p>}
      {!!data.warnings && <p>{data.warnings} importer warnings. Some references may be missing.</p>}
      <small>One file only. Overrides, templates, external files and unsupported YAML may leave gaps.</small>
    </div>
    <button className="ac-primary" disabled={opening} onClick={openDiagram}>{opening ? 'Arranging diagram…' : 'Explore in Sruja →'}</button>
    <small>Opens a separate local diagram with this result in Review. Connection labels and block notes stay with the diagram.</small>
    {!!steps.length && <Share key={target.id + ':' + pathIndex} text={summary(labels)} />}
  </section>
}

function Share({ text }: { text: string }) {
  const [status, setStatus] = useState('')
  return <details>
    <summary>Share an anonymous summary</summary>
    <pre>{text}</pre>
    <button onClick={async () => {
      try {
        await navigator.clipboard.writeText(text)
        setStatus('Copied')
      } catch {
        setStatus('Select and copy the text above.')
      }
    }}>Copy summary</button> <span role="status">{status}</span>
  </details>
}
