import { useRef, useState } from 'react'
import { MAX_RESOURCE_FILE_BYTES } from '../io/fileSize.ts'
import { mermaidKinds } from '../model/fromMermaid.ts'
import { useUi } from '../state/ui.ts'
import { DescribePreview } from './DescribePreview.tsx'
import { Dialog } from './Dialog.tsx'
import { withKindAt } from './describeKinds.ts'
import { IMPORT_HINTS, IMPORT_TABS, IMPORTED_SYSTEM, importDestination, openDiagramFile, submitImported, type ImportSource } from './importSheet.ts'
import { SheetTabs } from './SheetTabs.tsx'

/*
 * A system that exists already, brought in from the first screen: a Sruja diagram file, a flowchart in Mermaid's
 * words, or a deployed config file. Where it will be kept is said before anything is chosen. A file is read in this
 * browser and nothing is uploaded. What cannot be read is said here, beside the way to choose or to write again,
 * because a message put on show stands behind an open sheet. Nothing kept changes until a file is opened or a
 * drawing confirmed, so closing the sheet leaves everything as it was.
 */

/** What is put in the flowchart box as its invitation, in the smallest flowchart there is. */
const FLOWCHART_PLACEHOLDER = 'flowchart LR\n  app[Mobile app] --> api[Orders API]\n  api --> db[Orders DB]'

/**
 * Where the focus goes back to when the sheet closes: what had it, unless that is nothing a person chose. The pointer of
 * Safari does not move the focus to a button it presses, so a sheet opened with it was opened from the page or from the
 * drawing; it then goes back to the button on the canvas that opened it, where a keyboard puts it too.
 */
const openerOf = (focused: HTMLElement | null): HTMLElement | null =>
  focused === null || focused === document.body || focused === document.querySelector('.app__canvas') ? document.getElementById('empty-import') : focused

export function ImportSheet() {
  const open = useUi((state) => state.importing)
  if (!open) return null
  return <ImportForm />
}

/** Why something could not be brought in: what is wrong, and the first reasons when there are any. */
type Trouble = { message: string; detail?: string }

function ImportForm() {
  const [source, setSource] = useState<ImportSource>('file')
  const [name, setName] = useState(IMPORTED_SYSTEM)
  // Whether the person wrote the name themselves: then a file chosen after it does not name the system over it.
  const [nameGiven, setNameGiven] = useState(false)
  const [mermaid, setMermaid] = useState('')
  const [deployedText, setDeployedText] = useState('')
  const [deployedFile, setDeployedFile] = useState('')
  const [diagramRefused, setDiagramRefused] = useState(false)
  const [overrides, setOverrides] = useState<string[]>([])
  const [checking, setChecking] = useState(false)
  const [working, setWorking] = useState(false)
  const [trouble, setTrouble] = useState<Trouble | null>(null)
  const [previewFirst, setPreviewFirst] = useState(false)
  const [draft, setDraft] = useState<{ file: File; lines: string[] } | null>(null)
  const diagramInput = useRef<HTMLInputElement>(null)
  const deployedInput = useRef<HTMLInputElement>(null)

  const lines = source === 'mermaid' ? mermaidKinds(mermaid) : []
  const text = source === 'mermaid' ? mermaid : deployedText

  // The kinds were shown for the words as they were; the words have changed, so they are asked for again.
  const forget = () => {
    setChecking(false)
    setOverrides([])
    setTrouble(null)
  }

  const take = (next: ImportSource) => {
    setDraft(null)
    setSource(next)
    forget()
  }

  const close = () => useUi.getState().setImporting(false)

  // While something is being opened or drawn, its button keeps the focus and ignores a press: a disabled one would hand the
  // focus to the sheet itself, and a keyboard would have to find its way back to the very button that says how to try again.
  const chooseDiagram = async (file: File, preview = false) => {
    if (working) return
    setWorking(true)
    setTrouble(null)
    setDraft(null)
    const opened = await openDiagramFile(file, preview ? (lines) => setDraft({ file, lines }) : undefined)
    if (preview && !opened.opened && !opened.refusal) {
      setWorking(false)
      return
    }
    setWorking(false)
    // Not opened with nothing to say here: the store has said why over the page, which the sheet closes to show.
    if (opened.opened || opened.refusal === null) close()
    else {
      setTrouble(opened.refusal)
      setDiagramRefused(!preview)
    }
  }

  const chooseDeployed = (file: File) => {
    if (file.size > MAX_RESOURCE_FILE_BYTES) {
      setTrouble({ message: `"${file.name}" is larger than 5 MiB.`, detail: 'Open a smaller file.' })
      return
    }
    void file.text().then(
      (content) => {
        setDeployedFile(file.name)
        setDeployedText(content)
        setTrouble(null)
        // Named after the file, as a diagram file is. A file chosen to replace one that could not be read names it too.
        if (!nameGiven) setName(file.name.replace(/\.[^.]+$/, ''))
      },
      () => setTrouble({ message: `"${file.name}" could not be read in this browser.` }),
    )
  }

  // The first press shows the kinds guessed from a flowchart; the next draws what was confirmed.
  const showsFirst = !checking && lines.length > 0
  const draw = async (from: 'mermaid' | 'deployed') => {
    if (working) return
    if (showsFirst) {
      setChecking(true)
      return
    }
    setWorking(true)
    try {
      // Not opened with nothing to say here: the store has said why over the page, which the sheet closes to show.
      if (!(await submitImported(from, text, deployedFile, overrides, name))) close()
    } catch (caught) {
      setTrouble({ message: caught instanceof Error ? caught.message : String(caught) })
    } finally {
      setWorking(false)
    }
  }

  return (
    <Dialog title="Import existing system" onClose={close} opener={openerOf}>
      <div className="import">
        {/* First, so it is read and reached before anything is chosen; it says where the tab chosen below will keep the system. */}
        <p className="form__notice import__where" id="import-where" tabIndex={-1} data-first>
          {importDestination(source)}
        </p>
        <SheetTabs id="import" label="What the system comes from" tabs={IMPORT_TABS} chosen={source} onChoose={take} />
        <div className="describe__panel" role="tabpanel" id="import-tab-panel" aria-labelledby={`import-tab-${source}`} aria-describedby="import-where">
          <p className="dialog__text">{IMPORT_HINTS[source]}</p>
          {source !== 'file' && (
            <div className="describe__name">
              <label className="describe__name-label" htmlFor="import-name">
                Name
              </label>
              <input
                id="import-name"
                className="text-input"
                value={name}
                onChange={(event) => {
                  setName(event.target.value)
                  setNameGiven(true)
                }}
              />
            </div>
          )}
          {source === 'mermaid' ? (
            <textarea
              name="mermaid"
              id="import-mermaid"
              className="text-input text-area describe__outline"
              rows={9}
              aria-label="Your flowchart, in Mermaid's words"
              placeholder={FLOWCHART_PLACEHOLDER}
              value={mermaid}
              onChange={(event) => {
                setMermaid(event.target.value)
                forget()
              }}
            />
          ) : source === 'deployed' ? (
            <>
              <input
                ref={deployedInput}
                id="import-deployed-file"
                type="file"
                accept=".yml,.yaml,.json"
                hidden
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  // Cleared, so the same file chosen again is a change the box can tell of.
                  event.target.value = ''
                  if (file) chooseDeployed(file)
                }}
              />
              <button type="button" className="button" onClick={() => deployedInput.current?.click()}>
                {deployedFile ? `Chosen: ${deployedFile} (change…)` : 'Choose deployed file…'}
              </button>
            </>
          ) : (
            <>
              <input
                ref={diagramInput}
                id="import-diagram-file"
                type="file"
                accept=".json,application/json"
                hidden
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  event.target.value = ''
                  if (file) void chooseDiagram(file, previewFirst)
                }}
              />
              <button type="button" className="button" onClick={() => {
                setPreviewFirst(false)
                diagramInput.current?.click()
              }}>
                {working && !previewFirst ? 'Opening…' : diagramRefused ? 'Choose another file…' : 'Choose a file…'}
              </button>
              <button type="button" className="button" onClick={() => {
                setPreviewFirst(true)
                diagramInput.current?.click()
              }}>
                {working && previewFirst ? 'Reading…' : 'Preview a draft…'}
              </button>
            </>
          )}
        </div>
        {draft && source === 'file' && (
          <div className="form__notice import__trouble">
            <p role="status">Local preview. Check the draft against your source. Unknown retries do not mean zero.</p>
            <ul>{draft.lines.map((line, index) => <li key={index}>{line}</li>)}</ul>
            <button type="button" className="button" onClick={() => void chooseDiagram(draft.file)}>Open this draft</button>
          </div>
        )}
        {checking && source === 'mermaid' && (
          <DescribePreview lines={lines} overrides={overrides} outline={false} onKind={(at, kind) => setOverrides(withKindAt(overrides, at, kind))} />
        )}
        {/*
          Always here and empty when it has nothing to say: a status that arrives with its words already in it is not
          said by every screen reader.
        */}
        <div role="status" className={trouble ? 'form__notice is-warning import__trouble' : 'visually-hidden'}>
          {trouble ? (
            <div>
              <p>{trouble.message}</p>
              {trouble.detail && <ul>{trouble.detail.split('\n').map((reason, at) => <li key={at}>{reason}</li>)}</ul>}
            </div>
          ) : (
            working && source === 'file' && 'Opening…'
          )}
        </div>
        {source !== 'file' && (
          <button type="button" className="button" disabled={text.trim() === ''} onClick={() => void draw(source)}>
            {working ? 'Drawing…' : showsFirst ? 'Show types' : 'Draw it'}
          </button>
        )}
      </div>
    </Dialog>
  )
}
