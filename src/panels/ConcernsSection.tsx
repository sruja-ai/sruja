import { useState } from 'react'
import { assessment, categories, statuses, validDay, type Concern } from '../model/concerns.ts'
import { readExternalUrl } from '../model/externalLinks.ts'
import { calendarToday } from '../model/today.ts'
import { useDiagram } from '../state/store.ts'
import { FoldingSection } from './FoldingSection.tsx'

const empty: Concern[] = []

export function ConcernsSection({ block }: { block: string | null }) {
  const items = useDiagram(({ model }) => (block === null ? model : model.nodes.find(node => node.id === block))?.concerns) ?? empty
  const [editing, edit] = useState<{ index: number; original: Concern[]; draft: Concern } | null>(null)
  const draft = editing?.draft
  const update = (fields: Partial<Concern>) => {
    if (editing) edit({ ...editing, draft: { ...editing.draft, ...fields } })
  }
  const issue = editing && editing.original !== items ? 'The list changed. Cancel and reopen the concern.'
    : draft?.source?.trim() && !readExternalUrl(draft.source).ok ? 'Enter a web address without credentials.'
    : draft?.assessed && (!validDay(draft.assessed) || draft.assessed > calendarToday()) ? 'Choose today or an earlier date.'
    : null
  const save = () => {
    if (!editing || !draft?.impact.trim() || issue) return
    const next = [...items]
    next[editing.index] = draft
    useDiagram.getState().setConcerns(block, next)
    edit(null)
  }
  return (
    <FoldingSection title="Team concerns" count={items.length} defaultOpen={items.length > 0}>
      {items.map((item, index) => (
        <div key={index} className="decisions__one">
          <p className="decisions__statement">{item.category} · {item.impact}</p>
          <p className="decisions__words">{item.status} · {item.owner ?? 'No owner'} · {assessment(item)}</p>
          {!editing && (
            <div className="decisions__actions">
              <button type="button" className="link-button" onClick={() => edit({ index, original: items, draft: item })}>Edit concern</button>
              <button type="button" className="link-button" onClick={() => useDiagram.getState().setConcerns(block, items.filter((_, at) => at !== index))}>Remove concern</button>
            </div>
          )}
        </div>
      ))}
      {draft ? (
        <div className="decisions__form">
          <label className="field"><span className="field__label">Concern category</span><select name="concern-category" className="text-input" value={draft.category} onChange={e => update({ category: e.target.value as Concern['category'] })}>
            {categories.map(value => <option key={value}>{value}</option>)}
          </select></label>
          <label className="field"><span className="field__label">Assessment</span><select name="concern-status" className="text-input" value={draft.status} onChange={e => update({ status: e.target.value as Concern['status'] })}>
            {statuses.map(value => <option key={value}>{value}</option>)}
          </select></label>
          <label className="field"><span className="field__label">Impact</span><textarea name="concern-impact" className="text-input" rows={3} value={draft.impact} onChange={e => update({ impact: e.target.value })} /></label>
          <label className="field"><span className="field__label">Responsible owner</span><input name="concern-owner" className="text-input" value={draft.owner ?? ''} onChange={e => update({ owner: e.target.value })} /></label>
          <label className="field"><span className="field__label">Assessment date</span><input name="concern-assessed" className="text-input" type="date" value={draft.assessed ?? ''} onChange={e => update({ assessed: e.target.value })} /></label>
          <label className="field"><span className="field__label">Evidence URL</span><input name="concern-source" className="text-input" type="url" value={draft.source ?? ''} onChange={e => update({ source: e.target.value })} /></label>
          <p className="form__notice">Shared copies include the impact and owner. The evidence URL stays private.</p>
          {issue && <p role="alert">{issue}</p>}
          <div className="decisions__actions">
            <button type="button" className="button" disabled={!draft.impact.trim() || Boolean(issue)} onClick={save}>Keep concern</button>
            <button type="button" className="button" onClick={() => edit(null)}>Cancel</button>
          </div>
        </div>
      ) : (
        <button type="button" className="button" onClick={() => edit({ index: items.length, original: items, draft: { category: 'Cost', status: 'Open question', impact: '' } })}>Add concern</button>
      )}
    </FoldingSection>
  )
}
