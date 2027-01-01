import { useRef, useState } from 'react'

import { blockForComponent, readBackstageCatalog, applyBackstage, collectSelections } from '../io/backstage.ts'
import type { BackstagePreviewChoices } from '../io/backstage.ts'
import type { BackstageComponent, BackstageResult, BackstageSelection } from '../io/backstage.ts'
import { MAX_RESOURCE_FILE_BYTES } from '../io/fileSize.ts'
import type { BlockAbout, Model, ModelNode } from '../model/types.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { Dialog } from './Dialog.tsx'

/*
 * Owners and links from a Backstage catalog-info.yaml (roadmap #178): a local file, read here, shown
 * against the blocks it maps to, and applied — the chosen fields together, one undo step. A field the
 * block already carries is a conflict, and stays what it was unless it is confirmed away. Nothing is
 * fetched; the catalog is read, not consulted.
 */

/** Which fields of one component are on offer, and which of them are conflicts with the block's own words. */
const fieldsOf = (component: BackstageComponent, block: ModelNode | undefined): { field: keyof BlockAbout; imported: string; conflict: boolean }[] => {
  const values: Partial<BlockAbout> = { ...(component.owner !== undefined ? { owner: component.owner } : {}), ...component.links }
  return (Object.entries(values) as [keyof BlockAbout, string][]).map(([field, imported]) => ({
    field,
    imported,
    conflict: block?.about?.[field] !== undefined && block.about[field] !== imported,
  }))
}

/** Whether a field's box starts ticked: yes when the block carries nothing it would overwrite. */
const startsTicked = (component: BackstageComponent, block: ModelNode | undefined, field: keyof BlockAbout): boolean => {
  const [one] = fieldsOf(component, block).filter((entry) => entry.field === field)
  return one !== undefined && !one.conflict
}


/** The preview the sheet shows once a file is read: components against blocks, before anything changes. */
export function BackstagePreview({ result, model, chosen, onTick, selections, onApply }: { result: Extract<BackstageResult, { ok: true }>; model: Model; chosen: BackstagePreviewChoices; onTick: (key: string, ticked: boolean) => void; selections: BackstageSelection[]; onApply: (selections: BackstageSelection[]) => void }) {
  const rows = result.components.map((component) => ({ component, block: blockForComponent(component, model) }))
  // Every field carries its own box (the PR review caught the copy promising a confirm with no
  // control): a field the block already carries starts unticked, so overwriting it is one press.


  return (
    <div className="backstage">
      {rows.map(({ component, block }) => (
        <section key={component.name} className="backstage__component">
          <h3 className="backstage__name">
            {component.name} → {block ? block.name : <span className="backstage__none">no block with a name this close</span>}
          </h3>
          {block !== undefined && (
            <ul className="backstage__fields">
              {fieldsOf(component, block).map(({ field, imported, conflict }) => {
                const key = `${component.name}:${field}`
                const ticked = chosen[key] ?? startsTicked(component, block, field)
                return (
                  <li key={field} className={conflict ? 'backstage__field is-conflict' : 'backstage__field'}>
                    <input
                      id={`backstage-${key}`}
                      type="checkbox"
                      checked={ticked}
                      onChange={(event) => onTick(key, event.target.checked)}
                    />
                    <label htmlFor={`backstage-${key}`} className="backstage__field-name">
                      {field}
                    </label>
                    <span className="backstage__imported">{imported}</span>
                    <span className="backstage__source">
                      from Backstage{conflict ? ` — conflict with the block’s “${block.about?.[field]}”; tick to overwrite` : ''}
                    </span>
                  </li>
                )
              })}
            </ul>
          )}
          {component.unsupported.length > 0 && (
            <p className="backstage__unsupported">{component.unsupported.join('; ')}.</p>
          )}
        </section>
      ))}
      <button
        type="button"
        className="button button--primary"
        disabled={selections.length === 0}
        onClick={() => onApply(selections)}
      >
        Fill About from Backstage
      </button>
    </div>
  )
}

/** The sheet: a local catalog file, read here, previewed, and applied as one change. */
export function BackstageSheet() {
  const open = useUi((state) => state.backstage)
  const model = useDiagram((state) => state.model)
  const fileInput = useRef<HTMLInputElement>(null)
  const [result, setResult] = useState<BackstageResult | null>(null)
  // The confirmations live here, one level above the preview, so reading a new file can forget them.
  const [chosen, setChosen] = useState<BackstagePreviewChoices>({})
  const tick = (key: string, ticked: boolean) => setChosen((state) => ({ ...state, [key]: ticked }))
  // The button and the submission draw from the one array: whatever is ticked is what applies, and an
  // empty set disables the button instead of reporting an import that did nothing (PR-200 review).
  const selections = result !== null && result.ok ? collectSelections(result, model, chosen) : []

  if (!open) return null
  const close = () => {
    useUi.getState().setBackstage(false)
    setResult(null)
  }

  const readFile = async (file: File) => {
    if (file.size > MAX_RESOURCE_FILE_BYTES) {
      setChosen({})
      setResult({ ok: false, error: `"${file.name}" is larger than 5 MiB. Open a smaller file.` })
      return
    }
    const text = await file.text()
    // A new catalog forgets what was confirmed for the last one: an overwrite decided for one file
    // must never silently stand for the next (the PR-200 review caught it surviving).
    setChosen({})
    setResult(readBackstageCatalog(text))
  }

  return (
    <Dialog title="Import from Backstage" onClose={close} wide>
      <p className="dialog__text">
        Choose a <code>catalog-info.yaml</code>. Nothing leaves this browser, nothing is fetched from Backstage, and nothing changes until you confirm.
      </p>
      <div className="compare__file-bar">
        <input
          ref={fileInput}
          id="backstage-file"
          type="file"
          accept=".yml,.yaml"
          className="visually-hidden"
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) void readFile(file)
            event.target.value = ''
          }}
        />
        <button type="button" className="button button--primary" onClick={() => fileInput.current?.click()}>
          Choose a catalog file…
        </button>
      </div>
      {result && !result.ok && (
        <p className="form__notice is-warning" role="status">
          {result.error}
        </p>
      )}
      {result && result.ok && (
        <BackstagePreview
          result={result}
          model={model}
          chosen={chosen}
          onTick={tick}
          selections={selections}
          onApply={(applied) => {
            void useDiagram.getState().replace(applyBackstage(model, applied))
            useUi.getState().toast('info', 'The About fields were filled from the catalog. One undo takes them back.')
            close()
          }}
        />
      )}
    </Dialog>
  )
}
