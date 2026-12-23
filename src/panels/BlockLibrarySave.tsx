import { useState } from 'react'
import type { BlockSource, Model } from '../model/types.ts'
import { useDiagram } from '../state/store.ts'
import { saveBlockLibrary } from './blockLibraryFile.ts'
import { BlockLibraryProblems } from './BlockLibraryProblems.tsx'
import { TextField } from './fields.tsx'

/** The library the types of a diagram came from, when they all came from one. */
function onlySource(model: Model): BlockSource | undefined {
  const sources = Object.values(model.blockSources ?? {})
  return sources.length > 0 && sources.every((source) => source.library === sources[0]!.library) ? sources[0] : undefined
}

/** The form that saves the block types of the diagram as a library file. */
export function BlockLibrarySave() {
  const [open, setOpen] = useState(false)
  const [details, setDetails] = useState({ id: '', name: '', version: '1.0.0', maintainer: '' })
  const [problems, setProblems] = useState<string[]>([])

  const start = () => {
    const source = onlySource(useDiagram.getState().model)
    if (source) setDetails((now) => ({ ...now, id: source.library, name: source.name, version: source.version }))
    setProblems([])
    setOpen(true)
  }

  const save = async () => {
    const found = await saveBlockLibrary(useDiagram.getState().model, details)
    setProblems(found ?? [])
  }

  if (!open) return <button type="button" className="link-button" onClick={start}>Save these types as a library</button>

  return (
    <div className="block-library__form">
      <TextField label="Library name" value={details.name} onChange={(name) => setDetails((now) => ({ ...now, name }))} />
      <TextField label="Library id" value={details.id} placeholder="acme.platform" hint="Keep the same id in every version, so diagrams can be updated." onChange={(id) => setDetails((now) => ({ ...now, id }))} />
      <TextField label="Version" value={details.version} hint="Give it a new version when the types have changed." onChange={(version) => setDetails((now) => ({ ...now, version }))} />
      <TextField label="Maintainer" value={details.maintainer} onChange={(maintainer) => setDetails((now) => ({ ...now, maintainer }))} />
      <BlockLibraryProblems title="The library was not saved." problems={problems} />
      <div className="block-library__actions">
        <button type="button" className="button" onClick={() => void save()}>Download library</button>
        <button type="button" className="link-button" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </div>
  )
}
