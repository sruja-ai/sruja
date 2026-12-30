import { useState } from 'react'
import { designQuestionKey, retryCount, reviewRecords } from '../model/retryReview.ts'
import { FoldingSection } from './FoldingSection.tsx'
import type { ModelNode, ModelEdge, EvidenceEvent } from '../model/types.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'

const labels = { unknown: 'Open question', assumed: 'Working assumption', verified: 'Verified' }

export function RetryReview({ edge }: { edge: ModelEdge }) {
  return <Investigation target={edge} field="retries" />
}

export function DesignQuestions({ target }: { target: ModelNode | ModelEdge }) {
  const keys = Object.keys(target.evidence ?? {}).filter(key => designQuestionKey(key) && target.evidence?.[key]?.certainty)
  return <FoldingSection title="Design questions" count={keys.length} defaultOpen={keys.length > 0}>
    {keys.map(key => <Investigation key={key} target={target} field={key} />)}
    <Investigation target={target} field={null} />
  </FoldingSection>
}

function Investigation({ target, field }: { target: ModelNode | ModelEdge; field: string | null }) {
  const entry = field ? target.evidence?.[field] : undefined
  const retry = field === 'retries' && 'from' in target
  const count = retry ? retryCount(target) : undefined
  const records = reviewRecords(entry)
  const focused = useUi(state => state.reviewField === field)
  const [note, setNote] = useState('')
  const [source, setSource] = useState('')
  const save = (state: EvidenceEvent['state']) => {
    const record: EvidenceEvent = {
      state, ...(count !== undefined && { count }),
      ...(note.trim() && { note: note.trim() }),
      ...(source.trim() && { source: source.trim() }),
      at: new Date().toISOString(), by: useUi.getState().author.trim() || 'Someone',
    }
    if (retry) useDiagram.getState().recordRetries(target.id, record)
    else useDiagram.getState().recordQuestion(target, field, record)
    setNote('')
    setSource('')
  }

  return (
    <details className="retry-review" open={focused || undefined} data-review-field={!retry && focused || undefined}>
      <summary>{entry?.certainty ? labels[entry.certainty] : !retry ? 'Add a design question' : count === undefined ? 'Track a retry question' : 'Mark as assumed or verified'}{!retry && records[0]?.note && ' · ' + records[0].note}</summary>
      <label className="field">
        <span className="field__label">Question or finding</span>
        <input name={retry ? 'retry-note' : 'design-question'} className="text-input" placeholder={retry ? 'Does the provider retry?' : 'Is this operation idempotent?'} maxLength={500} value={note} onChange={event => setNote(event.target.value)} />
      </label>
      <label className="field">
        <span className="field__label">Source or experiment (optional)</span>
        <input name={retry ? 'retry-source' : 'design-source'} className="text-input" placeholder="Contract, test or link" maxLength={500} value={source} onChange={event => setSource(event.target.value)} />
      </label>
      {!retry ? <>
        <button type="button" className="button" disabled={!note.trim() && entry?.certainty !== 'verified'} onClick={() => save('unknown')}>{entry?.certainty === 'verified' ? 'Reopen' : 'Save question'}</button>
        <button type="button" className="button" disabled={!note.trim()} onClick={() => save('assumed')}>Save assumption</button>
        {entry && <button type="button" className="button" disabled={!note.trim()} onClick={() => save('verified')}>Resolve</button>}
      </> : count === undefined
        ? <button type="button" className="button" onClick={() => save('unknown')}>Save open question</button>
        : <>
            <button type="button" className="button" onClick={() => save('assumed')}>{entry?.certainty === 'verified' ? 'Reopen' : 'Save assumption'}</button>
            <button type="button" className="button" onClick={() => save('verified')}>Verify {count} {count === 1 ? 'retry' : 'retries'}</button>
          </>}
      {!!records.length && <ol aria-label={retry ? 'Retry history' : 'Question history'}>
        {records.map((row, index) => <li key={index}>
          <strong>{labels[row.state]}{row.count === undefined ? '' : ' · ' + row.count}</strong>
          <div>{row.note}</div>
          {row.source && <div>Source: {row.source}</div>}
          <small>{row.by} · {row.at.slice(0, 10)}</small>
        </li>)}
      </ol>}
    </details>
  )
}
