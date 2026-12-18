import { useRef, useState } from 'react'
import { blockForComponent, readBackstageCatalog } from '../io/backstage.ts'
import { applyBackstage } from '../io/backstage.ts'
import type { BackstageComponent, BackstageResult, BackstageSelection } from '../io/backstage.ts'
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

/** The preview the sheet shows once a file is read: components against blocks, before anything changes. */
export function BackstagePreview({ result, model, onApply }: { result: Extract<BackstageResult, { ok: true }>; model: Model; onApply: (selections: BackstageSelection[]) => void }) {
  const rows = result.components.map((component) => ({ component, block: blockForComponent(component, model) }))
  const anyFill = rows.some((row) => row.block !== undefined && fieldsOf(row.component, row.block).some((field) => !field.conflict))

  return (
    <div className="backstage">
      {rows.map(({ component, block }) => (
        <section key={component.name} className="backstage__component">
          <h3 className="backstage__name">
            {component.name} → {block ? block.name : <span className="backstage__none">no block with a name this close</span>}
          </h3>
          {block !== undefined && (
            <ul className="backstage__fields">
              {fieldsOf(component, block).map(({ field, imported, conflict }) => (
                <li key={field} className={conflict ? 'backstage__field is-conflict' : 'backstage__field'}>
                  <span className="backstage__field-name">{field}</span>
                  <span className="backstage__imported">{imported}</span>
                  <span className="backstage__source">from Backstage{conflict ? ` — conflict: the block carries “${block.about?.[field]}”, which stands until you confirm` : ''}</span>
                </li>
              ))}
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
        disabled={!anyFill}
        onClick={() => {
          const selections: BackstageSelection[] = []
          for (const { component, block } of rows) {
            if (!block) continue
            const fields = fieldsOf(component, block).filter((field) => !field.conflict).map((field) => field.field)
            if (fields.length > 0) selections.push({ component, blockId: block.id, fields })
          }
          onApply(selections)
        }}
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

  if (!open) return null
  const close = () => {
    useUi.getState().setBackstage(false)
    setResult(null)
  }

  const readFile = async (file: File) => {
    const text = await file.text()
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
        <button type="button" className="button" onClick={() => fileInput.current?.click()}>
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
          onApply={(selections) => {
            void useDiagram.getState().replace(applyBackstage(model, selections))
            useUi.getState().toast('info', 'The About fields were filled from the catalog. One undo takes them back.')
            close()
          }}
        />
      )}
    </Dialog>
  )
}
