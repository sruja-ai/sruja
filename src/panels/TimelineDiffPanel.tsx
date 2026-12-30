import { ExternalLink } from 'lucide-react'
import { useT } from '../i18n/useT.ts'
import type { MessageKey } from '../i18n/messages.en.ts'
import { formatTimelineDate, parseTimelineDate, sourceLabelOf } from '../io/timeline.ts'
import type { TimelineChangeKind, TimelineDiffResult, TimelineRevision } from '../io/timeline.ts'
import type { RevisionDisplay } from './timelineDisplay.ts'
import { DecisionChanges } from './DecisionChanges.tsx'

const KIND_LABELS: Readonly<Record<TimelineChangeKind, string>> = {
  added: 'Added',
  removed: 'Removed',
  renamed: 'Renamed',
  changed: 'Changed',
}

/** Displays the textual diff summary, changed items, and linked recorded decisions for two revisions. */
export function TimelineDiffPanel({
  hasHistory,
  confirmedEmpty,
  fromRevision,
  toRevision,
  fromDisplay,
  toDisplay,
  singleVersionKey,
  sameRevision,
  scopeMismatch,
  loadError,
  comparison,
  onSelectTarget,
}: {
  hasHistory: boolean
  confirmedEmpty: boolean
  fromRevision: TimelineRevision | null
  toRevision: TimelineRevision | null
  fromDisplay?: RevisionDisplay
  toDisplay?: RevisionDisplay
  singleVersionKey?: MessageKey
  sameRevision: boolean
  scopeMismatch: boolean
  loadError: string | null
  comparison: TimelineDiffResult | null
  onSelectTarget: (targetId: string) => void
}) {
  const t = useT()
  return (
    <section className="timeline__compare" aria-label="Changes between revisions">
      <h3 className="timeline__heading">Changes</h3>
      {!hasHistory && singleVersionKey && (
        <p className="timeline__note">{t(singleVersionKey)}</p>
      )}
      {!hasHistory && !singleVersionKey && confirmedEmpty && (
        <p className="timeline__note">
          Select From and To on two versions to see changes to blocks and connections.
        </p>
      )}
      {!hasHistory && !singleVersionKey && !confirmedEmpty && (
        <p className="timeline__note">
          Choose two available versions to compare them.
        </p>
      )}
      {hasHistory && fromRevision && toRevision && (
        <p className="timeline__pair">
          Comparing <strong>{fromDisplay?.accessibleName ?? fromRevision.label}</strong> ({sourceLabelOf(fromRevision.source)}) →{' '}
          <strong>{toDisplay?.accessibleName ?? toRevision.label}</strong> ({sourceLabelOf(toRevision.source)})
        </p>
      )}
      {scopeMismatch && (
        <p className="timeline__notice">
          The selected team version does not contain a diagram with this exact ID, so it cannot be compared directly. You can still open that version from the milestones list.
        </p>
      )}
      {loadError && (
        <p className="timeline__notice" role="alert">{loadError}</p>
      )}
      {hasHistory && !scopeMismatch && sameRevision && (
        <p className="timeline__note">Choose two different revisions to compare.</p>
      )}
      {hasHistory && !scopeMismatch && !sameRevision && !comparison && !loadError && (
        <p className="timeline__note" role="status">Loading revision snapshots…</p>
      )}
      {comparison && (
        <>
          <p className="timeline__summary" role="status" aria-live="polite">
            {comparison.summaryText}
          </p>
          {comparison.items.length > 0 && (
            <ul className="timeline__changes" aria-label="List of changes">
              {comparison.items.map((item) => (
                <li key={`${item.kind}:${item.targetType}:${item.id}`} className={`timeline__change is-${item.kind}`}>
                  <span className="timeline__change-kind">{KIND_LABELS[item.kind]}</span>
                  <span>{item.name}</span>
                  <span className="timeline__change-detail">
                    {item.targetType === 'block' ? 'block' : 'connection'}
                    {item.detail ? ` · ${item.detail}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}

          {comparison.policyChanges.length > 0 && (
            <section aria-label="Policy changes">
              <h4 className="timeline__heading">Policy changes</h4>
              <ul className="timeline__decisions">
                {comparison.policyChanges.map((line, i) => <li className="timeline__decision" key={i}>{line}</li>)}
              </ul>
            </section>
          )}
          {comparison.decisionChanges === null && (
            <p className="timeline__note">Review baselines omit decision history. Compare full versions to see when decisions changed.</p>
          )}
          {comparison.decisionChanges && comparison.decisionChanges.length > 0 && (
            <DecisionChanges changes={comparison.decisionChanges} />
          )}

          <div>
            <h4 className="timeline__heading">Recorded decisions</h4>
            {comparison.decisions.length === 0 ? (
              <p className="timeline__note">No recorded decisions are linked to the changed elements or diagram.</p>
            ) : (
              <ul className="timeline__decisions">
                {comparison.decisions.map((decision) => (
                  <li key={decision.id} className="timeline__decision">
                    <span>
                      <strong>{decision.targetName}:</strong> {decision.statement}
                    </span>
                    <span className="timeline__meta">
                      <span>{decision.status}</span>
                      {decision.date && parseTimelineDate(decision.date) !== null && (
                        <time dateTime={decision.date}>{formatTimelineDate(decision.date)}</time>
                      )}
                    </span>
                    <span className="timeline__decision-links">
                      {decision.selectable && (
                        <button type="button" className="link-button" onClick={() => onSelectTarget(decision.target)}>
                          Select on canvas
                        </button>
                      )}
                      {decision.href && (
                        <a className="link-button" href={decision.href} target="_blank" rel="noopener noreferrer">
                          Read ADR <ExternalLink size={12} aria-hidden="true" />
                        </a>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </section>
  )
}
