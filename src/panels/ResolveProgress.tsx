import { useState } from 'react'
import type { ProgressSync } from '../io/progressSync.ts'

export function ResolveProgress({ sync }: { sync: ProgressSync }) {
  const [choices, setChoices] = useState(new Map<string, string>())
  const { pending } = sync.read()
  if (!pending) return null
  if (!pending.merge) return <div className="plan-warning">
    <strong>Account diagrams changed</strong>
    <p>These edits belong to an earlier comparison. Copy your plan before discarding them to review the new diagrams.</p>
    <button type="button" className="button" onClick={() => sync.resolve(choices)}>Discard edits and review latest</button>
  </div>

  return <section className="plan-warning target-picker" aria-label="Resolve progress">
    <strong role="alert">{pending.merge.conflicts.length === 1 ? 'Another device changed this status' : 'Another device changed these statuses'}</strong>
    {pending.merge.conflicts.map(row => (
      <div key={row.key} role="group" aria-label={row.item}>
        <strong>{row.item}</strong>
        <p>Previously {row.base || 'Unspecified'}</p>
        <div className="target-tools">
          {([['Keep mine', row.local], ['Use account', row.remote]] as const).map(([label, status]) =>
            <div key={label}>
              <p>{label === 'Keep mine' ? 'Mine' : 'Account'} · {status || 'Unspecified'}</p>
              <button type="button" className={choices.get(row.key) === status ? 'button button--primary' : 'button'}
                aria-pressed={choices.get(row.key) === status}
                onClick={() => setChoices(new Map(choices).set(row.key, status))}>{label}</button>
            </div>)}
        </div>
      </div>
    ))}
    <button type="button" className="button button--primary"
      disabled={choices.size !== pending.merge.conflicts.length} onClick={() => sync.resolve(choices)}>Apply choices</button>
  </section>
}
