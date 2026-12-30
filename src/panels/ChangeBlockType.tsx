import { TypeHints } from './TypeHints.tsx'
import { useT } from '../i18n/useT.ts'
import { useRef, useState } from 'react'
import { planBlockTypeChange, supportsTypeChange } from '../model/changeBlockType.ts'
import { isGroup } from '../model/groups.ts'
import { isNote } from '../model/notes.ts'
import type { ModelNode } from '../model/types.ts'
import { groupPalette, paletteEntry } from '../packs/resolve.ts'
import { useDiagram } from '../state/store.ts'

export function ChangeBlockType({ node }: { node: ModelNode }) {
  const t = useT()
  const model = useDiagram(state => state.model)
  const packs = useDiagram(state => state.packs)
  const unclassified = node.type === 'unclassified'
  const [type, setType] = useState<string | null>(null)
  const choice = type ?? (unclassified ? node.type : null)
  const toggle = useRef<HTMLButtonElement>(null)
  const picker = useRef<HTMLSelectElement>(null)
  if (!supportsTypeChange(node, packs)) return null

  const plan = type ? planBlockTypeChange(model, packs, node.id, type) : null
  const current = choice === null ? undefined : paletteEntry(packs, node.type)
  const close = () => {
    setType(null)
    // The first Apply replaces the picker with the Change type button.
    requestAnimationFrame(() => (toggle.current ?? picker.current)?.focus())
  }
  return (
    <div
      className="field"
      data-handles-escape={type !== null || undefined}
      onKeyDown={(event) => {
        if (type === null || event.key !== 'Escape' || event.nativeEvent.isComposing) return
        event.preventDefault()
        event.stopPropagation()
        close()
      }}
    >
      {!unclassified && (
        <button type="button" className="button" ref={toggle} aria-expanded={type !== null} onClick={() => setType(type === null ? node.type : null)}>
          Change type
        </button>
      )}
      {choice !== null && (
        <>
          <label className="field">
            <span className="field__label">{unclassified ? t('quickAdd.setType') : 'New block type'}</span>
            <select ref={picker} id="block-type" className="text-input" value={choice} onChange={event => setType(event.target.value)}>
              {current?.baseOnly && <option value={current.type}>{current.label}</option>}
              {groupPalette(packs).map(([category, entries]) => (
                <optgroup key={category} label={category}>
                  {entries.filter(entry => !isGroup(entry) && !isNote(entry)).map(entry => (
                    <option key={entry.type} value={entry.type}>{entry.label}</option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          {unclassified && type === null && (
            <TypeHints name={node.name} nodeId={node.id} choose={selected => {
              setType(selected)
              picker.current?.focus()
            }} />
          )}
          <div role="status">
            {plan && plan.removed.length > 0 && (
              <p className="form__notice is-warning">These settings and their evidence will be removed — {plan.removed.join(', ')}.</p>
            )}
            {plan && plan.relationships.length > 0 && (
              <>
                <p className="field__hint">Check that these connections still make sense. They will stay unchanged.</p>
                <ul>
                  {plan.relationships.map(link => (
                    <li key={link.id}>{link.description}{link.differs && <strong> (differs from the suggested interaction)</strong>}</li>
                  ))}
                </ul>
              </>
            )}
          </div>
          {(!unclassified || plan) && (
            <>
              <button type="button" className="button" disabled={!plan} onClick={() => {
                if (type && plan) useDiagram.getState().changeBlockType(node.id, type)
                close()
              }}>Apply type</button>
              <button type="button" className="button" onClick={close}>Cancel</button>
            </>
          )}
        </>
      )}
    </div>
  )
}
