import { valueChangeId, type DeployedValueChange } from '../io/deployed/diff.ts'
import type { JsonValue } from '../model/types.ts'

const valueText = (value: JsonValue | undefined): string => {
  if (value === undefined || value === null) return 'unknown'
  if (typeof value === 'boolean') return value ? 'yes' : 'no'
  return String(value)
}

/** The settings a deployed file gives that the diagram has otherwise. `onUse` takes one from the file, and is left out for a view-only diagram. */
export function DeployedValueChanges({ changes, filename, onUse }: {
  changes: readonly DeployedValueChange[]
  filename: string
  onUse?: (id: string) => void
}) {
  if (changes.length === 0) return null
  return (
    <section className="compare__group" aria-label="Changed values">
      <h3 className="compare__group-title">
        Different in {filename} <span className="compare__group-count">{changes.length}</span>
      </h3>
      <ul className="compare__diff-list">
        {changes.map((change) => {
          const id = valueChangeId(change)
          return (
            <li key={id} className="compare__diff-row">
              <span>
                <strong>{change.current.name}</strong> · {change.label}: {valueText(change.from)} → {valueText(change.to)}
              </span>
              {onUse && (
                <button type="button" className="button" aria-label={`Use ${valueText(change.to)} for ${change.label} of ${change.current.name}`} onClick={() => onUse(id)}>
                  Use {valueText(change.to)}
                </button>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
