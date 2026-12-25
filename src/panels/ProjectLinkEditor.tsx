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

export function ProjectLinkEditor({ project, source, diagram, block, busy }: Props) {
  const [expanded, expand] = useState(false)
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
  async function inspect(path: string) {
    select(undefined)
    choose('')
    warn('')
    if (!path) return
    wait(true)
    try {
      const file = await project.open(path)
      if (old && (old.documentId !== file.documentId || !file.diagrams.has(old.diagramId))) {
        throw new Error('Choose the file containing ' + old.documentId + '#' + old.diagramId + '.')
      }
      select(file)
      choose(old?.diagramId ?? (file.diagrams.size === 1 ? [...file.diagrams.keys()][0]! : ''))
    } catch (error) {
      warn(error instanceof Error ? error.message : String(error))
    } finally {
      wait(false)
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
      warn(error instanceof Error ? error.message : String(error))
    } finally {
      wait(false)
    }
  }

  return <div className="project__edit">
    <button type="button" className="button" aria-expanded={expanded} disabled={busy || waiting}
      onClick={() => expand(!expanded)}>{label} · {node.name}</button>
    {expanded && <>
      {old && <p>Find the moved file for {old.document}#{old.diagramId}. Both IDs must match.</p>}
      <label>Target file
        <select name="project-target-file" disabled={busy || waiting} defaultValue={target?.path ?? ""} onChange={event => void inspect(event.target.value)}>
          <option value="">Choose a file…</option>
          {project.entries.filter(path => path !== source.path).map(path => <option key={path} value={path}>{path}</option>)}
        </select>
      </label>
      {target && <label>Target diagram
        <select name="project-target-diagram" disabled={busy || waiting || !!old} value={choice} onChange={event => choose(event.target.value)}>
          <option value="">Choose a diagram…</option>
          {[...target.diagrams].map(([id, entry]) => <option key={id} value={id}>{entry.name} · {id}</option>)}
        </select>
      </label>}
      {error && <p role="alert" className="form__notice is-warning">{error}</p>}
      {target && choice && <>
        <p>{source.path} · {block} → {target.path} ({target.documentId}#{choice})</p>
        <p>This download keeps the original ID. Review the change, replace {source.path} and choose the folder again. The current view stays unchanged.</p>
        <button type="button" className="button button--primary" disabled={busy || waiting} onClick={() => void download()}>Download revised file</button>
      </>}
    </>}
  </div>
}
