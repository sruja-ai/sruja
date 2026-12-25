import { ArrowLeft, Minus, Plus } from 'lucide-react'
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { OpensIcon } from '../canvas/icons.tsx'
import { browserProject } from '../io/browserProject.ts'
import { coloursOf } from '../io/exportFile.ts'
import { svgPicture } from '../io/exports.ts'
import type { ImportedDiagram } from '../io/parseDrawing.ts'
import type { ProjectDocument, ProjectLink } from '../io/projectLinks.ts'
import { shapeBoxOf } from '../model/blockText.ts'
import { isGroup } from '../model/groups.ts'
import { packRegistry, packsOfModel } from '../packs/appRegistry.ts'
import { IconButton } from './IconButton.tsx'
import './project.css'

type Project = ReturnType<typeof browserProject>
type Visit = {
  source: ProjectDocument
  diagram: ImportedDiagram
  selected?: string
  zoom: number
  left: number
  top: number
}
type Problem = { message: string; retry?: () => void }

function visit(source: ProjectDocument, diagram: ImportedDiagram): Visit {
  return { source, diagram, zoom: 1, left: 0, top: 0 }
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
  const current = history.at(-1)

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

  async function load(where: string, read: () => Promise<Visit[]>) {
    if (busy) return
    setBusy(true)
    setProblem(undefined)
    try {
      setHistory(await read())
    } catch (error) {
      setProblem({ message: where + ' — ' + messageOf(error), retry: () => void load(where, read) })
    } finally {
      setBusy(false)
    }
  }

  function open(snapshot: Project, path: string) {
    void load(path, async () => {
      const source = await snapshot.open(path)
      const main = source.diagrams.values().next().value
      if (!main) throw new Error('No diagram in this file.')
      return [visit(source, main)]
    })
  }

  function choose(input: HTMLInputElement) {
    if (!input.files?.length || busy) return
    try {
      const snapshot = browserProject(Array.from(input.files), packRegistry)
      setProject(snapshot)
      setHistory([])
      setProblem(undefined)
      const [only] = snapshot.entries
      if (only && snapshot.entries.length === 1) open(snapshot, only)
    } catch (error) {
      setProblem({ message: messageOf(error) })
    } finally {
      input.value = ''
    }
  }

  function follow(from: Visit, link: ProjectLink | string) {
    if (!project) return
    const { source, diagram, selected } = from
    const destination = typeof link === 'string' ? '#' + link : link.document + '#' + link.diagramId
    void load(`${source.path}#${diagram.id} / ${selected} → ${destination}`, async () => {
      const { target, diagram: next } = typeof link === 'string'
        ? { target: source, diagram: source.diagrams.get(link) }
        : await project.follow(source, link)
      if (!next) throw new Error('Unknown diagram ID ' + destination)
      return [...history.slice(0, -1), from, visit(target, next)]
    })
  }

  return (
    <div className="project">
      {!current && <p className="dialog__text">Choose the folder containing the linked diagrams, or select JSON files together if they share one folder. Nothing is saved or imported.</p>}
      <div className="project__row">
        {current && <button type="button" className="button" disabled={busy} onClick={() => {
          setHistory(history.slice(0, -1))
          setProblem(undefined)
        }}><ArrowLeft size={14} /> Back</button>}
        <button type="button" className="button" disabled={busy} onClick={() => folder.current?.click()}>Choose folder…</button>
        <input hidden name="project-folder" type="file" multiple {...{ webkitdirectory: '' }} ref={folder} onChange={event => choose(event.currentTarget)} />
        <button type="button" className="button" disabled={busy} onClick={() => files.current?.click()}>Choose files…</button>
        <input hidden name="project-files" type="file" multiple accept=".json" ref={files} onChange={event => choose(event.currentTarget)} />
      </div>
      {busy && <div role="status">Opening diagram…</div>}
      {problem && <div role="alert" className="form__notice is-warning">
        {problem.message}{' '}
        {problem.retry && <button type="button" className="button" onClick={problem.retry}>Retry</button>}
      </div>}
      {project && !current && <>
        <strong>Choose a starting file</strong>
        <div className="project__entries">
          {project.entries.map(path => <button type="button" className="button" disabled={busy} key={path} onClick={() => open(project, path)}>{path}</button>)}
        </div>
      </>}
      {current && <Drawing key={history.length} initial={current} follow={follow} busy={busy} />}
    </div>
  )
}

function Drawing({ initial, follow, busy }: {
  initial: Visit
  follow: (from: Visit, link: ProjectLink | string) => void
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

  function enter(id: string) {
    const link = blocks.find(block => block.node.id === id)?.link
    const view = canvas.current
    if (!view || !link || busy) return
    select(id)
    follow({ source, diagram, selected: id, zoom, left: view.scrollLeft, top: view.scrollTop }, link)
  }

  return <div className="project" onKeyDown={event => {
    if (event.key.toLowerCase() === 'o' && !event.altKey && !event.metaKey && !event.ctrlKey && !event.repeat && selected) enter(selected)
  }}>
    <div className="project__row">
      <div className="project__name" role="status">
        {diagram.name && <strong>{diagram.name}</strong>}
        <div>{source.path}#{diagram.id}</div>
      </div>
      <IconButton label="Zoom out" disabled={zoom <= 0.25} onClick={() => setZoom(zoom - 0.25)}><Minus size={16} /></IconButton>
      {zoom * 100}%
      <IconButton label="Zoom in" disabled={zoom >= 3} onClick={() => setZoom(zoom + 0.25)}><Plus size={16} /></IconButton>
    </div>
    <div className="project__canvas" ref={canvas} tabIndex={0} role="region" aria-label="Project diagram">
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
              onClick={event => { event.currentTarget.focus({ preventScroll: true }); select(node.id) }}
              onDoubleClick={() => enter(node.id)} />
            {link && <button type="button" className="project__mark" aria-label={'Open ' + node.name} title={'Open ' + node.name}
              disabled={busy} style={{ left: left + width, top: isGroup(node) ? top : top + height }}
              onClick={() => enter(node.id)}><OpensIcon /></button>}
          </Fragment>
        })}
      </div>
    </div>
    {blocks.some(block => block.link) && <div className="project__row project__hint"><OpensIcon /><span>Open a linked diagram with its marker, or select the block and press <kbd>O</kbd>.</span></div>}
  </div>
}
