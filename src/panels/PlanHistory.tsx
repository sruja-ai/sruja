import { useState } from 'react'
import type { PlanSnapshot } from '../io/targetHistory.ts'
import { implementationProgress } from '../model/implementationProgress.ts'

export function PlanHistory({ history, clear, busy, account }: { account?: boolean; history: PlanSnapshot[]; clear: () => void; busy: boolean }) {
  const [confirm, setConfirm] = useState(false)
  return <details className="plan-history">
    <summary>Plan history ({history.length})</summary>
    <p>Newest first. Only reported statuses count toward progress.</p>
    {history.map((entry, index) => {
      const previous = history[index + 1]
      const same = previous && previous.current === entry.current && previous.target === entry.target
      const progress = implementationProgress(same ? previous.items : [], entry.items)
      return <section key={entry.id}>
        <strong>#{history.length - index} · {new Date(entry.at).toLocaleString()}</strong>
        <p>{progress.total} changes · {progress.built} built · {progress.inProgress} in progress · {progress.unspecified} unspecified</p>
        {previous && !same && <p>New diagram revision. Statuses start fresh.</p>}
        {same && progress.changes.map((change, i) => <p key={i}>{change.item} · {change.before} → {change.after}</p>)}
        <details>
          <summary>Saved changes</summary>
          <p>Current {entry.current.slice(7, 15)} → Target {entry.target.slice(7, 15)}</p>
          {entry.items.map(item => <p key={item.key}>{item.item} · {item.status || 'Unspecified'}</p>)}
        </details>
      </section>
    })}
    {confirm ? <>
      <p>Remove this plan and its history from {account ? 'your account' : 'this browser'}?{account && ' Other devices may retain offline copies.'} Local diagrams stay in your Library. This cannot be undone.</p>
      <div className="target-tools">
        <button className="button" type="button" disabled={busy} onClick={() => setConfirm(false)}>Cancel</button>
        <button className="button" type="button" disabled={busy} onClick={clear}>{account ? 'Remove account plan' : 'Remove saved plan'}</button>
      </div>
    </> : <button className="button" type="button" disabled={busy} onClick={() => setConfirm(true)}>{account ? 'Delete from account' : 'Forget plan'}</button>}
  </details>
}
