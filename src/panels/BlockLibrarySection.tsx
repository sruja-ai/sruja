import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import type { BlockLibrary } from '../model/blockLibrary.ts'
import { blockLibraryPlanLines, planBlockLibrary } from '../model/blockLibraryPlan.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { readBlockLibraryFile } from './blockLibraryFile.ts'
import { BlockLibraryProblems } from './BlockLibraryProblems.tsx'
import { BlockLibrarySave } from './BlockLibrarySave.tsx'

/** The part of the Custom blocks sheet where block types are added from a library file, or saved as one. */
export function BlockLibrarySection() {
  const hasTypes = useDiagram((state) => (state.model.blocks ?? []).length > 0)
  const [library, setLibrary] = useState<BlockLibrary | null>(null)
  const [problems, setProblems] = useState<string[]>([])
  const picker = useRef<HTMLInputElement>(null)
  // Only the file chosen last is shown, whichever is read first.
  const lastRead = useRef(0)

  const choose = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    // Cleared, so choosing the same file again after correcting it is a change.
    event.target.value = ''
    if (!file) return
    const read = ++lastRead.current
    setLibrary(null)
    setProblems([])
    const result = await readBlockLibraryFile(file)
    if (read !== lastRead.current) return
    if (result.ok) setLibrary(result.library)
    else setProblems(result.errors)
  }

  const close = () => {
    setLibrary(null)
    picker.current?.focus()
  }

  return (
    <section className="block-library" aria-labelledby="block-library-title">
      <h3 id="block-library-title" className="block-library__title">Block library</h3>
      <label className="field">
        <span className="field__label">Add from a library file</span>
        <input ref={picker} name="block-library" type="file" accept=".json,application/json" onChange={(event) => void choose(event)} />
        <span className="field__hint">You see what changes before anything is added. The file is only read as data and stays in this browser.</span>
      </label>
      <BlockLibraryProblems title="This library cannot be used. Nothing was added." problems={problems} />
      {library && <Preview library={library} onClose={close} />}
      {hasTypes && <BlockLibrarySave />}
    </section>
  )
}

function Preview({ library, onClose }: { library: BlockLibrary; onClose: () => void }) {
  const model = useDiagram((state) => state.model)
  const packs = useDiagram((state) => state.packs)
  const heading = useRef<HTMLHeadingElement>(null)
  const plan = planBlockLibrary(model, library, packs)

  useEffect(() => heading.current?.focus(), [])

  const add = () => {
    if (useDiagram.getState().addBlockLibrary(library) !== null) return
    useUi.getState().toast('info', `${library.name} ${library.version} was added to this diagram.`, {
      action: { label: 'Undo', run: () => useDiagram.getState().undo() },
    })
    onClose()
  }

  return (
    <div className="block-library__preview">
      <h4 ref={heading} tabIndex={-1} className="block-library__title">{library.name} {library.version}</h4>
      {(library.maintainer || library.description) && <p className="dialog__text">{[library.maintainer, library.description].filter(Boolean).join(' · ')}</p>}
      <ul className="block-library__lines">
        {blockLibraryPlanLines(plan).map((line) => <li key={line}>{line}</li>)}
      </ul>
      <div className="block-library__actions">
        {plan.problem === null && !plan.upToDate && (
          <button type="button" className="button" onClick={add}>{plan.versionsHere.length > 0 ? 'Update the diagram' : 'Add to the diagram'}</button>
        )}
        <button type="button" className="link-button" onClick={onClose}>{plan.problem === null && !plan.upToDate ? 'Cancel' : 'Close'}</button>
      </div>
    </div>
  )
}
