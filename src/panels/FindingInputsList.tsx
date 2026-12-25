import type { TargetInputs } from '../packs/core/deployment.ts'

/** Lists the inputs that prompted a question, distinguishing omitted defaults from explicit values. */
export function FindingInputsList({ entries }: { entries: readonly TargetInputs[] }) {
  const showTarget = entries.length > 1
  return (
    <div className="finding__inputs">
      <span className="finding__inputs-heading">Based on</span>
      <ul className="finding__inputs-list">
        {entries.flatMap((entry) =>
          entry.inputs.map((input) => (
            <li key={`${entry.targetId}:${input.key}`} className={`finding__input is-${input.source}`}>
              {showTarget && <span className="finding__input-target">{entry.targetName} · </span>}
              <span className="finding__input-label">{input.label}:</span> {input.value}
            </li>
          )),
        )}
      </ul>
    </div>
  )
}
