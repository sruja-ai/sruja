import { ArrowLeft, Minus, Plus } from 'lucide-react'
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { OpensIcon } from '../canvas/icons.tsx'
import { browserProject } from '../io/browserProject.ts'
import { projectCopy } from '../io/projectCopy.ts'
import { downloadBlob } from '../io/importExport.ts'
import { coloursOf } from '../io/exportFile.ts'
import { svgPicture } from '../io/exports.ts'
import type { ImportedDiagram } from '../io/parseDrawing.ts'
import type { ProjectDocument, ProjectLink } from '../io/projectLinks.ts'
import { shapeBoxOf } from '../model/blockText.ts'
import { isGroup } from '../model/groups.ts'
import { packRegistry, packsOfModel } from '../packs/appRegistry.ts'
import { IconButton } from './IconButton.tsx'
import { ProjectLinkEditor } from './ProjectLinkEditor.tsx'
import './project.css'

type Project = ReturnType<typeof browserProject>
type ViewState = {
  selected?: string
  zoom: number
  left: number
  top: number
}
type Visit = ViewState & {
  id: number
  source: ProjectDocument
  diagram: ImportedDiagram
}
type Problem = { message: string; retry?: () => void }

let nextVisitId = 1
function visit(source: ProjectDocument, diagram: ImportedDiagram): Visit {
  return { id: nextVisitId++, source, diagram, zoom: 1, left: 0, top: 0 }
}

const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error)

// The selection, resolver and history live only for the lifetime of this sheet.
export function ProjectBrowser() {
  const [project, setProject] = useState<Project>()
  const [history, setHistory] = useState<Visit[]>([])
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<Problem>()
  const folder = useRef<HTMLInputElement>(null)
  const files = useRef<HTMLInputElement>(null)
  const viewRef = useRef<ViewState | undefined>(undefined)
  const pending = useRef(false)
  const focusRetry = useRef(false)
  const focusEntry = useRef<string | undefined>(undefined)
  const retryButton = useRef<HTMLButtonElement>(null)
  const entryButtons = useRef(new Map<string, HTMLButtonElement>())
  const current = history.at(-1)

  useLayoutEffect(() => {
    if (problem?.retry && focusRetry.current) {
      focusRetry.current = false
      retryButton.current?.focus()
      return
    }
    if (!current && focusEntry.current) {
      const path = focusEntry.current
      focusEntry.current = undefined
      const button = entryButtons.current.get(path) ?? entryButtons.current.values().next().value
      button?.focus()
    }
  })

  // Keep drops anywhere on this modal (including its backdrop) out of the editor's window handler.
  useEffect(() => {
    if (typeof document === 'undefined') return
    function stopDrop(event: DragEvent) {
      event.preventDefault()
      event.stopPropagation()
    }
    document.addEventListener('dragover', stopDrop)
    document.addEventListener('drop', stopDrop)
    return () => {
      document.removeEventListener('dragover', stopDrop)
      document.removeEventListener('drop', stopDrop)
    }
  }, [])

  async function load(where: string, read: () => Promise<Visit[]>, retrying = false) {
    if (pending.current) return
    pending.current = true
    focusRetry.current = retrying
    setBusy(true)
    setProblem(undefined)
    try {
      const next = await read()
      focusRetry.current = false
      setHistory(next)
    } catch (error) {
      setProblem({ message: where + ' — ' + messageOf(error), retry: () => void load(where, read, true) })
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  function open(snapshot: Project, path: string) {
    focusEntry.current = undefined
    void load(path, async () => {
      const source = await snapshot.open(path)
      const main = source.diagrams.values().next().value
      if (!main) throw new Error('No diagram in this file.')
      return [visit(source, main)]
    })
  }

  function choose(input: HTMLInputElement) {
    if (!input.files?.length) return
    if (pending.current) {
      input.value = ''
      return
    }
    try {
      const snapshot = browserProject(Array.from(input.files), packRegistry)
      setProject(snapshot)
      setHistory([])
      setProblem(undefined)
      focusEntry.current = undefined
      focusRetry.current = false
      viewRef.current = undefined
      const [only] = snapshot.entries
      if (only && snapshot.entries.length === 1) open(snapshot, only)
    } catch (error) {
      setProblem({ message: messageOf(error) })
    } finally {
      input.value = ''
    }
  }

  function follow(link: ProjectLink | string) {
    if (!project || !current) return
    const source = current
    const destination = typeof link === 'string' ? '#' + link : link.document + '#' + link.diagramId
    const selected = viewRef.current?.selected ?? source.selected
    void load(`${source.source.path}#${source.diagram.id} / ${selected} → ${destination}`, async () => {
      const { target, diagram: next } = typeof link === 'string'
        ? { target: source.source, diagram: source.source.diagrams.get(link) }
        : await project.follow(source.source, link)
      if (!next) throw new Error('Unknown diagram ID ' + destination)
      // Capture the view after the read settles, so changes made while it was pending are kept on Back.
      const from: Visit = { ...source, ...viewRef.current }
      return [...history.slice(0, -1), from, visit(target, next)]
    })
  }

  return (
    <div className="project">
      {!current && <p className="dialog__text">Choose the folder containing the linked diagrams, or select JSON files together if they share one folder. Nothing is saved or imported.</p>}
      <div className="project__row">
        {current && <button type="button" className="button" disabled={busy} onClick={() => {
          const leaving = history.at(-1)
          const rest = history.slice(0, -1)
          setHistory(rest)
          setProblem(undefined)
          focusRetry.current = false
          if (!rest.length && leaving) focusEntry.current = leaving.source.path
        }}><ArrowLeft size={14} /> Back</button>}
        <button type="button" className="button" disabled={busy} onClick={() => folder.current?.click()}>Choose folder…</button>
        <input hidden name="project-folder" type="file" multiple {...{ webkitdirectory: '' }} ref={folder} onChange={event => choose(event.currentTarget)} />
        <button type="button" className="button" disabled={busy} onClick={() => files.current?.click()}>Choose files…</button>
        <input hidden name="project-files" type="file" multiple accept=".json" ref={files} onChange={event => choose(event.currentTarget)} />
      </div>
      {project && current && <OfflineCopy key={"copy-" + current.id} project={project} current={current} busy={busy} />}
      {busy && <div role="status">Opening diagram…</div>}
      {problem && <div role="alert" className="form__notice is-warning">
        {problem.message}{' '}
        {problem.retry && <button ref={retryButton} type="button" className="button" onClick={problem.retry}>Retry</button>}
      </div>}
      {project && !current && <>
        <strong>Choose a starting file</strong>
        <div className="project__entries">
          {project.entries.map(path => <button type="button" className="button" disabled={busy} key={path} ref={element => {
            if (element) entryButtons.current.set(path, element)
            else entryButtons.current.delete(path)
          }} onClick={() => open(project, path)}>{path}</button>)}
        </div>
      </>}
      {project && current && <Drawing project={project} key={current.id} initial={current} viewRef={viewRef} loading={pending} follow={follow} busy={busy} />}
    </div>
  )
}

function Drawing({ project, initial, viewRef, loading, follow, busy }: {
  project: Project
  initial: Visit
  viewRef: { current: ViewState | undefined }
  loading: { current: boolean }
  follow: (link: ProjectLink | string) => void
  busy: boolean
}) {
  const { diagram, source } = initial
  const [zoom, setZoom] = useState(initial.zoom)
  const [selected, select] = useState(initial.selected)
  const canvas = useRef<HTMLDivElement>(null)
  const { model } = diagram
  const { image, blocks } = useMemo(() => {
    const packs = packsOfModel(model)
    const links = new Map(source.links.filter(link => link.diagram === diagram.id).map(link => [link.block, link]))
    // Render the artwork as an isolated image. Native buttons supply all the marks, including local opens.
    const artwork = { ...model, nodes: model.nodes.map(node => ({ ...node, opens: undefined })) }
    const { svg, ...bounds } = svgPicture(artwork, packs, { look: 'transparent', scale: 1 }, coloursOf('current'))
    const image = { ...bounds, src: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg) }
    const blocks = model.nodes.map(node => ({
      node, link: links.get(node.id) ?? node.opens, box: shapeBoxOf(model, node, packs),
    }))
    return { image, blocks }
  }, [model, source, diagram.id])

  useLayoutEffect(() => {
    const view = canvas.current
    if (!view) return
    view.scrollTo(initial.left, initial.top)
    const target = view.querySelector<HTMLElement>('[aria-pressed="true"]') ?? view
    target.focus({ preventScroll: true })
  }, [initial])

  useLayoutEffect(() => {
    viewRef.current = {
      selected,
      zoom,
      left: canvas.current?.scrollLeft ?? initial.left,
      top: canvas.current?.scrollTop ?? initial.top,
    }
  })

  function choose(id: string) {
    if (viewRef.current) viewRef.current = { ...viewRef.current, selected: id }
    select(id)
  }

  function zoomTo(next: number) {
    if (viewRef.current) viewRef.current = { ...viewRef.current, zoom: next }
    setZoom(next)
  }

  function enter(id: string) {
    const link = blocks.find(block => block.node.id === id)?.link
    const view = canvas.current
    if (!view || !link || busy || loading.current) return
    choose(id)
    if (viewRef.current) viewRef.current = { ...viewRef.current, left: view.scrollLeft, top: view.scrollTop }
    follow(link)
  }

  return <div className="project" onKeyDown={event => {
    if (canvas.current?.contains(event.target as Node) && event.key.toLowerCase() === 'o' && !event.altKey && !event.metaKey && !event.ctrlKey && !event.repeat && selected) enter(selected)
  }}>
    <div className="project__row">
      <div className="project__name" role="status">
        {diagram.name && <strong>{diagram.name}</strong>}
        <div>{source.path}#{diagram.id}</div>
      </div>
      <IconButton label="Zoom out" disabled={zoom <= 0.25} onClick={() => zoomTo(zoom - 0.25)}><Minus size={16} /></IconButton>
      {zoom * 100}%
      <IconButton label="Zoom in" disabled={zoom >= 3} onClick={() => zoomTo(zoom + 0.25)}><Plus size={16} /></IconButton>
    </div>
    <div className="project__canvas" ref={canvas} tabIndex={0} role="region" aria-label="Project diagram"
      onScroll={event => {
        if (viewRef.current) viewRef.current = { ...viewRef.current, left: event.currentTarget.scrollLeft, top: event.currentTarget.scrollTop }
      }}>
      <div className="project__picture" style={{ width: image.width * zoom, height: image.height * zoom }}>
        <img src={image.src} alt="" draggable={false} />
        {blocks.map(({ node, link, box }) => {
          const left = (box.x - image.left) * zoom
          const top = (box.y - image.top) * zoom
          const width = box.w * zoom
          const height = box.h * zoom
          return <Fragment key={node.id}>
            <button type="button" aria-label={'Select ' + node.name} aria-pressed={selected === node.id}
              className="project__block" style={{ left, top, width, height, zIndex: isGroup(node) ? 0 : 1 }}
              onClick={event => { event.currentTarget.focus({ preventScroll: true }); choose(node.id) }}
              onDoubleClick={() => enter(node.id)} />
            {link && <button type="button" className="project__mark" aria-label={'Open ' + node.name} title={'Open ' + node.name}
              disabled={busy} style={{ left: left + width, top: isGroup(node) ? top : top + height }}
              onClick={() => enter(node.id)}><OpensIcon /></button>}
          </Fragment>
        })}
      </div>
    </div>
    {selected && <ProjectLinkEditor key={selected} project={project} source={source} diagram={diagram.id} block={selected} busy={busy} />}
    {blocks.some(block => block.link) && <div className="project__row project__hint"><OpensIcon /><span>Open a linked diagram with its marker, or select the block and press <kbd>O</kbd>.</span></div>}
  </div>
}

function OfflineCopy({ project, current, busy }: { project: Project; current: Visit; busy: boolean }) {
  const [copy, setCopy] = useState<Awaited<ReturnType<typeof projectCopy>>>()
  const [error, setError] = useState<string>()
  const [working, setWorking] = useState(false)
  async function preview() {
    setWorking(true)
    setError(undefined)
    try {
      setCopy(await projectCopy(project, current.source, current.diagram.id))
    } catch (cause) {
      setError(messageOf(cause))
    } finally {
      setWorking(false)
    }
  }
  return <div>
    <button type="button" className="button" disabled={busy || working}
      aria-expanded={!!copy} onClick={() => copy ? setCopy(undefined) : void preview()}>
      {working ? 'Checking links…' : copy ? 'Hide preview' : 'Preview offline copy'}
    </button>
    {error && <p role="alert" className="form__notice is-warning">{error}</p>}
    {copy && <>
      <p role="status">The copy includes {copy.count} {copy.count === 1 ? 'diagram' : 'diagrams'} from these files.</p>
      <ul className="project__files">{copy.files.map(path => <li key={path}>{path}</li>)}</ul>
      <p>Open this JSON as one system without the folder. It keeps notes and external links. Check them before sharing.</p>
      <button type="button" className="button button--primary" disabled={busy}
        onClick={() => downloadBlob(new Blob([copy.text], { type: 'application/json' }), 'project-copy.json')}>Download JSON</button>
    </>}
  </div>
}
