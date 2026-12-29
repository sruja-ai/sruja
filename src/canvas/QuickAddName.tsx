import { LayoutGrid } from 'lucide-react'
import type { RefObject } from 'react'
import { useT } from '../i18n/useT.ts'
import type { PaletteEntry } from '../packs/types.ts'
import type { ModelNode } from '../model/types.ts'

type NameProps = {
  root: RefObject<HTMLDivElement | null>
  position: { left: number; top: number }
  suggestion: PaletteEntry | undefined
  acceptType: (type: string) => void
  label: string
  draft: string
  joins: string | null
  existing: readonly ModelNode[]
  setDraft: (value: string) => void
  place: (name: string) => void
  joinExisting: (id: string) => void
  pickType: () => void
  dismiss: () => void
}

export function QuickAddName({ root, position, label, suggestion, acceptType, draft, joins, existing, setDraft, place, joinExisting, pickType, dismiss }: NameProps) {
  const t = useT()
  const name = draft.trim()
  return (
    <div id="quick-add-dialog" className="quick-add quick-add--name" style={position} ref={root} role="dialog"
      aria-label={t('quickAdd.addBlock')} onKeyDown={event => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
        event.preventDefault()
        event.stopPropagation()
        dismiss()
      }}>
      <label className="quick-add__name" htmlFor="quick-add-name">{t('quickAdd.name')}</label>
      <div className="quick-add__field">
        <input id="quick-add-name" autoFocus value={draft} placeholder={t('quickAdd.example')} enterKeyHint="done"
          onChange={event => setDraft(event.target.value)}
          onKeyDown={event => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
            event.preventDefault()
            if (name) place(name)
          }} />
      </div>
      <div aria-live="polite">
        {suggestion && (
          <button type="button" id="quick-add-suggestion" className="quick-add__suggestion" onClick={() => {
            acceptType(suggestion.type)
            root.current?.querySelector('input')?.focus()
          }}>
            {t('quickAdd.useType', { type: suggestion.label })}
          </button>
        )}
      </div>
      {joins && <p className="quick-add__note">{t('quickAdd.joinedFrom')} <strong>{joins}</strong></p>}
      <div className="quick-add__controls">
        <button type="button" className="button" id="quick-add-types" onClick={pickType}><LayoutGrid size={14} aria-hidden="true" /><span>{label}</span></button>
        <button type="button" className="button button--primary" disabled={!name} onClick={() => place(name)}>{t('quickAdd.add')}</button>
      </div>
      {name && existing.length > 0 && (
        <>
          <p className="quick-add__section">{t('quickAdd.connectExisting')}</p>
          {existing.slice(0, 3).map(block => (
            <button type="button" key={block.id} className="quick-add__option" onClick={() => joinExisting(block.id)}>
              <span className="quick-add__label">{block.name}</span>
            </button>
          ))}
        </>
      )}
    </div>
  )
}
