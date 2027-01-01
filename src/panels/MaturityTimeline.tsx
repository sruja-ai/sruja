import { useState } from 'react'
import type { AssessmentSnapshot } from '../io/maturityHistory.ts'
import { maturityProgress, type MaturityRow } from '../model/maturityProgress.ts'
import { milestones } from './maturity.ts'

const changes = {
  advanced: 'Advanced', lower: 'Lower stage', updated: 'Evidence changed',
  unchanged: 'Unchanged', added: 'Added', removed: 'Removed',
}

function stage(row?: MaturityRow) {
  if (!row) return 'No assessment'
  return milestones[row.records.length - 1]?.stage ?? (row.designed ? 'Designed' : 'Concept')
}

export function RecentProgress({ before, after, draft }: {
  before: MaturityRow[]; after: MaturityRow[]; draft: boolean
}) {
  const differences = maturityProgress(before, after).filter(item => item.change !== 'unchanged')
  if (!differences.length) return null
  return <div className="maturity-progress">
    <strong>{draft ? 'Since the last save' : 'Latest changes'}</strong>
    {differences.map(({ name, change }) => {
      const from = before.find(row => row.name === name)
      const to = after.find(row => row.name === name)
      return <p key={name}>{name} · {change === 'updated' ? changes[change] : stage(from) + ' → ' + stage(to)}</p>
    })}
  </div>
}

function Progress({ before, after }: { before: MaturityRow[]; after: MaturityRow[] }) {
  return <ul>{maturityProgress(before, after).map(({ name, change }) => {
    const from = before.find(row => row.name === name)
    const to = after.find(row => row.name === name)
    return <li key={name}><strong>{name}</strong> · {changes[change]}<br />
      <span>{stage(from)} → {stage(to)}</span>
    </li>
  })}</ul>
}

export function MaturityTimeline({ history, revision, busy, clear }: {
  history: AssessmentSnapshot[]; revision: string; busy: boolean; clear: () => void
}) {
  const [confirm, setConfirm] = useState(false)
  const latest = history[0]
  if (!latest) return null
  return <details>
    <summary>Assessment history ({history.length})</summary>
    <p>Newest first. Each entry compares with the previous save. Later stages are self-reported. A lower stage can mean evidence needs to be recorded again.</p>
    {history.map((entry, i) => {
      const previous = history[i + 1]
      return <section key={entry.id}>
        <h3>#{history.length - i} · {new Date(entry.at).toLocaleString()}</h3>
        <p>{entry.revision === revision ? 'Current revision' : 'Different revision'} · {entry.revision.slice(7, 19)}</p>
        {previous ? <Progress before={previous.rows} after={entry.rows} /> : <p>First assessment</p>}
        <details>
          <summary>Saved stages and evidence</summary>
          {entry.rows.map(row => <div key={row.name}>
            <strong>{row.name} · {stage(row)}</strong>
            <p>{row.summary}</p>
            {row.records.map((text, index) => <p key={index}>{milestones[index]!.stage} · {text}</p>)}
          </div>)}
        </details>
      </section>
    })}
    {confirm ? <>
      <p>Remove all saved assessments for this diagram from this browser? This cannot be undone.</p>
      <button className="button" type="button" disabled={busy} onClick={() => setConfirm(false)}>Cancel</button>
      <button className="button" type="button" disabled={busy} onClick={clear}>Remove all assessments</button>
    </> : <button className="button" type="button" disabled={busy} onClick={() => setConfirm(true)}>Clear assessment history</button>}
  </details>
}
