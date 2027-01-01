import { useDiagrams } from '../state/diagrams.ts'
import type { ShareActions, ShareSheet as Sheet } from './share.ts'

const RECORDS_LEFT_OUT_MSG = 'This diagram has evidence and decisions about policy checks. They are left out, so people who open the link will not see them.'

/**
 * Whether a copy carries where each value came from, and the evidence and decisions about policy checks. It stands in every sheet that sends a copy, and
 * only when the bundle records any evidence: with none, the choice would change nothing. It stays
 * while the copy is too large to send, so a choice that made it too large can be taken back.
 */
export function EvidenceOption({ sheet, actions }: { sheet: Sheet; actions: ShareActions }) {
  const hasEvidence = useDiagrams((state) => state.shareHasEvidence())
  const hasRecords = useDiagrams((state) => state.shareNamesInPolicyRecords())
  if (!hasEvidence) return null
  return (
    <>
      <label className="share__option">
        <input
          id="share-include-evidence"
          type="checkbox"
          checked={sheet.includeEvidence}
          disabled={sheet.doing !== 'nothing'}
          onChange={(event) => actions.setIncludeEvidence(event.target.checked)}
        />
        <span className="share__option-words">
          <strong>Include evidence and where values came from</strong>
          <span>Includes names, dates, confidence, investigation notes and sources, and policy evidence and decisions. Leave this off to share only the origin and status of open questions and assumptions.</span>
        </span>
      </label>
      {hasRecords && !sheet.includeEvidence && <p className="dialog__text">{RECORDS_LEFT_OUT_MSG}</p>}
    </>
  )
}
