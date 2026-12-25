import type { FormEvent, KeyboardEvent } from 'react'
import { RECORD_LINK_LIMIT } from '../model/policyRecords.ts'
import type { DraftProblems, RecordDraft } from './policyRecordDraft.ts'
import { PolicyEditorField } from './PolicyEditorField.tsx'

const CHOICES = { evidence: ['supports', 'contradicts', 'does not apply'], decision: ['accepted', 'exception', 'change needed'] }

/** The form for evidence or for a decision. The words are kept when it is closed with Escape, and given up with Cancel. */
export function PolicyRecordForm({ id, draft, problems, about, change, save, close, cancel }: {
  id: string
  draft: RecordDraft
  problems: DraftProblems
  /** The name of the block or connection it is about. */
  about: string
  change: (patch: Partial<RecordDraft>) => void
  save: () => void
  close: () => void
  cancel: () => void
}) {
  const decides = draft.kind === 'decision'
  const field = (key: 'words' | 'ask' | 'link' | 'until' | 'who', label: string, more: { hint?: string; multiline?: boolean; date?: boolean } = {}) => (
    <PolicyEditorField id={`${id}-${key}`} label={label} value={draft[key]} problem={problems[key]} onChange={(value) => change({ [key]: value })} {...more} />
  )
  // The browser itself holds the form back while a date is only half written.
  const submit = (event: FormEvent) => {
    event.preventDefault()
    save()
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
    // The dialog or the canvas would take the key too.
    event.preventDefault()
    event.stopPropagation()
    close()
  }
  return (
    <form className="policy-records__form" aria-label={`${decides ? 'Decision' : 'Evidence'} about ${about}`} onSubmit={submit} onKeyDown={onKeyDown}>
      <PolicyEditorField id={`${id}-choice`} label={decides ? 'Decision' : 'What the evidence says'} value={draft.choice} problem={problems.choice} onChange={(choice) => change({ choice })}>
        <option value="">Choose</option>
        {CHOICES[draft.kind].map((choice) => <option key={choice}>{choice}</option>)}
      </PolicyEditorField>
      {!decides && (
        <label className="policy-records__check">
          <input type="checkbox" id={`${id}-restricted`} checked={draft.restricted} onChange={(event) => change({ restricted: event.target.checked })} />
          The source is restricted
        </label>
      )}
      {!decides && draft.restricted
        ? field('ask', 'Whom or where to ask', { hint: 'Only this is kept. Do not write what the source says.' })
        : field('words', decides ? 'Reason' : 'Evidence', { multiline: true, hint: 'Up to 500 characters.' })}
      {!decides && !draft.restricted && field('link', 'Link (optional)', { hint: `HTTP or HTTPS, up to ${RECORD_LINK_LIMIT} characters.` })}
      {!decides && field('until', 'Good until (optional)', { date: true })}
      {decides && draft.choice === 'exception' && field('until', 'Holds until', { date: true, hint: 'The exception holds through this date.' })}
      {field('who', 'Your name')}
      {problems.form && <p className="field__problem" role="alert">{problems.form}</p>}
      <div className="policy-records__actions">
        <button type="submit" className="button button--primary">{decides ? 'Save decision' : 'Save evidence'}</button>
        <button type="button" className="button" onClick={cancel}>Cancel</button>
      </div>
    </form>
  )
}
