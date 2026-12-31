import type { Model } from '../model/types.ts'
import { blockingLabel, severityLabel } from '../rules/severity.ts'
import type { Finding } from '../rules/types.ts'
import { targetTitle } from './proposedChange.ts'

/** A question the engine asks of the proposed drawing and not of the current one, drawn as a review card is. It can be read and opened; nothing here is put aside or answered, since the drawing it asks about is not the one on screen. */
export function ProposedFinding({ finding, model }: { finding: Finding; model: Model }) {
  const impact = finding.kind !== 'invariant' ? 'Suggestion · does not block checks' : finding.outcome === 'unverified' ? 'Needs confirmation · blocks checks' : 'Rule broken · blocks checks'
  return (
    <li className={`finding is-${finding.severity}`}>
      <div className="finding__main">
        <span className="finding__top">
          <span className="finding__severity">{severityLabel(finding.severity)}</span>
          <span className="finding__subject"><span className="finding__target">{targetTitle(model, finding.targetId)}</span></span>
        </span>
        <span className="finding__kind" title={blockingLabel(finding)}>{impact}</span>
        <span className="finding__question">{finding.question}</span>
      </div>
      <details className="proposal__why">
        <summary className="link-button">Why this question</summary>
        <p>{finding.why}</p>
        {finding.suggestion !== undefined && <p>{finding.suggestion}</p>}
      </details>
    </li>
  )
}
