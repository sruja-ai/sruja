import { useEffect, useRef, useState } from 'react'
import type { browserProject } from '../io/browserProject.ts'
import { downloadBlob } from '../io/importExport.ts'
import type { ProjectDocument } from '../io/projectLinks.ts'

type Props = {
  project: ReturnType<typeof browserProject>
  source: ProjectDocument
  diagram: string
  block: string
  busy: boolean
}

/** Returns the diagram's name. Its ID is added when another diagram in the file has the same name, and stands in for a missing name. */
function diagramLabel(file: ProjectDocument, id: string): string {
  const name = file.diagrams.get(id)?.name.trim()
  if (!name) return id
  const isShared = [...file.diagrams].some(([other, entry]) => other !== id && entry.name.trim() === name)
  return isShared ? `${name} (${id})` : name
}

export function ProjectLinkEditor({ project, source, diagram, block, busy }: Props) {
  const [expanded, expand] = useState(false)
  const [path, setPath] = useState('')
  const [target, select] = useState<ProjectDocument>()
  const [choice, choose] = useState('')
  const [waiting, wait] = useState(false)
  const [error, warn] = useState('')
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => { live.current = false }
  }, [])
  const old = source.links.find(link => link.diagram === diagram && link.block === block)
  const node = source.diagrams.get(diagram)?.model.nodes.find(item => item.id === block)
  if (!node || node.opens !== undefined) return null
  const label = old ? 'Repair link' : 'Link to another file'
  // A file that cannot be used is cleared from the list, so it can be chosen again once it is fixed.
  async function inspect(path: string) {
    setPath(path)
    select(undefined)
    choose('')
    warn('')
    if (!path) return
    wait(true)
    try {
      const file = await project.open(path)
      if (!live.current) return
      if (old && old.documentId !== file.documentId) throw new Error(`${path} is not the file this link opened. Choose the one that was at ${old.document}.`)
      if (old && !file.diagrams.has(old.diagramId)) throw new Error(`${path} no longer has the diagram this link opened.`)
      select(file)
      choose(old?.diagramId ?? (file.diagrams.size === 1 ? [...file.diagrams.keys()][0]! : ''))
    } catch (error) {
      if (!live.current) return
      const message = error instanceof Error ? error.message : String(error)
      warn(message.includes(path) ? message : `${path}: ${message}`)
      setPath('')
    } finally {
      if (live.current) wait(false)
    }
  }

  async function download() {
    if (!target || !choice) return
    warn('')
    wait(true)
    try {
      const text = await project.revise(source, diagram, block, target.path, choice)
      if (live.current) downloadBlob(new Blob([text], { type: 'application/json' }), 'revised-' + source.path.split('/').at(-1))
    } catch (error) {
      if (live.current) warn(error instanceof Error ? error.message : String(error))
    } finally {
      if (live.current) wait(false)
    }
  }

  return <div className="project__edit">
    <button type="button" className="button" aria-expanded={expanded} disabled={busy || waiting}
      onClick={() => expand(!expanded)}>{label} · {node.name || block}</button>
    {expanded && <>
      {old && <p>This link opened {old.document}. If that file moved, choose where it is now.</p>}
      <label className="field"><span className="field__label">Target file</span>
        <select name="project-target-file" className="text-input" disabled={busy || waiting} value={path} onChange={event => void inspect(event.target.value)}>
          <option value="">Choose a file…</option>
          {project.entries.filter(path => path !== source.path).map(path => <option key={path} value={path}>{path}</option>)}
        </select>
      </label>
      {target && <label className="field"><span className="field__label">Target diagram</span>
        <select name="project-target-diagram" className="text-input" disabled={busy || waiting || !!old} value={choice} onChange={event => choose(event.target.value)}>
          <option value="">Choose a diagram…</option>
          {[...target.diagrams.keys()].map(id => <option key={id} value={id}>{diagramLabel(target, id)}</option>)}
        </select>
      </label>}
      {error && <p role="alert" className="form__notice is-warning">{error}</p>}
      {target && choice && <>
        <p>{node.name || block} → {target.path}{target.diagrams.get(choice)?.name.trim() && ' · ' + diagramLabel(target, choice)}</p>
        <p>This downloads a revised copy of {source.path}. Your folder is not changed. To use the link, replace {source.path} with the copy and choose the folder again.</p>
        <button type="button" className="button button--primary" disabled={busy || waiting} onClick={() => void download()}>Download revised file</button>
      </>}
    </>}
  </div>
}
