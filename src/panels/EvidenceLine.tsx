import { Check } from 'lucide-react'
import { isConfirmed, isPartialSource, needsConfirmation } from '../model/evidence.ts'
import type { Evidence, EvidenceOrigin } from '../model/types.ts'
import '../canvas/fact-states.css'

/** How each origin is said, in the words a person reads in the inspector. */
const ORIGIN_WORD: Record<EvidenceOrigin, string> = {
  human: 'Entered by a person',
  imported: 'Imported',
  inferred: 'Inferred',
  generated: 'Generated',
}

const dayOf = (at: string): string => at.slice(0, 10)

/**
 * Where one value came from: its origin and confirmation state stay visible on the main line,
 * while tool/actor, timestamp, and confidence are tucked inside a native details disclosure.
 * Confirmation is never inferred from value presence.
 */
export function EvidenceLine({ entry, onConfirm, what }: { entry: Evidence; onConfirm?: () => void; what?: string }) {
  const by = entry.origin === 'human' && isPartialSource(entry.tool) ? entry.actor : (entry.tool ?? entry.actor)
  const showActor = entry.actor && by === entry.tool && entry.actor !== by
  const confirmed = isConfirmed(entry)
  const unknown = entry.certainty === 'unknown'
  const assumed = !unknown && needsConfirmation(entry)
  const hasDetails = by !== undefined || entry.at !== undefined || entry.confidence !== undefined

  return (
    <span className={`evidence evidence--${entry.origin}`}>
      <span className="evidence__origin">{ORIGIN_WORD[entry.origin]}</span>
      {unknown && <span>Unknown</span>}
      {assumed && <span className="evidence__assumed">assumed</span>}
      {confirmed ? (
        <span className="evidence__confirmed">
          Confirmed{entry.confirmedBy !== undefined ? ` by ${entry.confirmedBy}` : ''}
          {entry.confirmedAt !== undefined ? ` on ${dayOf(entry.confirmedAt)}` : ''}
        </span>
      ) : (
        assumed &&
        onConfirm !== undefined && (
          <button type="button" className="evidence__confirm" aria-label={what === undefined ? undefined : `Confirm ${what}`} onClick={onConfirm}>
            <Check size={12} aria-hidden="true" />
            Confirm this value
          </button>
        )
      )}
      {hasDetails && (
        <details className="evidence__details">
          <summary className="evidence__details-summary">Details</summary>
          <span className="evidence__details-body">
            {showActor && <span className="evidence__detail">by {entry.actor}</span>}
            {by !== undefined && <span className="evidence__detail">{showActor ? 'Source' : 'by'} {by}</span>}
            {entry.at !== undefined && <span className="evidence__detail">on {dayOf(entry.at)}</span>}
            {entry.confidence !== undefined && <span className="evidence__detail">confidence {entry.confidence}</span>}
          </span>
        </details>
      )}
    </span>
  )
}
