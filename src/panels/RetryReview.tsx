import { useState } from 'react'
import { retryCount, retryRecords } from '../model/retryReview.ts'
import type { ModelEdge, RetryRecord } from '../model/types.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'

const labels = { unknown: 'Open question', assumed: 'Working assumption', verified: 'Verified' }

export function RetryReview({ edge }: { edge: ModelEdge }) {
  const entry = edge.evidence?.retries
  const count = retryCount(edge)
  const records = retryRecords(entry)
  const [note, setNote] = useState('')
  const [source, setSource] = useState('')
  const save = (state: RetryRecord['state']) => {
    useDiagram.getState().recordRetries(edge.id, {
      state, ...(count !== undefined && { count }),
      ...(note.trim() && { note: note.trim() }),
      ...(source.trim() && { source: source.trim() }),
      at: new Date().toISOString(), by: useUi.getState().author.trim() || 'Someone',
    })
    setNote('')
    setSource('')
  }

  return (
    <details className="retry-review">
      <summary>{entry?.certainty ? labels[entry.certainty] : count === undefined ? 'Track a retry question' : 'Mark as assumed or verified'}</summary>
      <label className="field">
        <span className="field__label">Question or finding</span>
        <input name="retry-note" className="text-input" placeholder="Does the provider retry?" maxLength={500} value={note} onChange={event => setNote(event.target.value)} />
      </label>
      <label className="field">
        <span className="field__label">Source or experiment (optional)</span>
        <input name="retry-source" className="text-input" placeholder="Contract, test or link" maxLength={500} value={source} onChange={event => setSource(event.target.value)} />
      </label>
      {count === undefined
        ? <button type="button" className="button" onClick={() => save('unknown')}>Save open question</button>
        : <>
            <button type="button" className="button" onClick={() => save('assumed')}>{entry?.certainty === 'verified' ? 'Reopen' : 'Save assumption'}</button>
            <button type="button" className="button" onClick={() => save('verified')}>Verify {count} {count === 1 ? 'retry' : 'retries'}</button>
          </>}
      {!!records.length && <ol aria-label="Retry history">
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
