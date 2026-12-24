import { useMemo, useState } from 'react'
import { comparisonUnavailableOf, deltaCountOf, deltaSince, readSnapshot, reviewBaselineOf } from '../io/reviewDelta.ts'
import type { ReviewDelta } from '../io/reviewDelta.ts'
import { changeSummaryOf } from '../io/changeSummary.ts'
import { downloadBlob } from '../io/importExport.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'

/*
 * What changed since the last human review (roadmap #173): one line where the review is marked, and
 * the groups beneath it when someone asks. The comparison is local, against the baseline marking the
 * drawing as checked recorded — never against a server, and never against nothing: an old checked
 * date with no baseline says so, and keeps its date.
 */

/** The line and the reading of "what changed since the review", for the diagram's own page. */
export function ReviewChanges() {
  const model = useDiagram((state) => state.model)
  const packs = useDiagram((state) => state.packs)
  const baseline = reviewBaselineOf(model)
  const unavailable = comparisonUnavailableOf(model)
  const unreadable = baseline !== undefined && readSnapshot(baseline.snapshot, model) === undefined
  // A file can hold the saved review without the checked date. The saved review names who and when as well.
  const reviewed = model.checked ?? baseline
  const [open, setOpen] = useState(false)
  const delta: ReviewDelta | null = useMemo(
    () => (baseline === undefined || unreadable ? null : deltaSince(baseline.snapshot, model, packs)),
    [baseline, unreadable, model, packs],
  )

  if (reviewed === undefined) return null
  if (unavailable || unreadable || delta === null) {
    return (
      <p className="review-changes is-unavailable">
        Comparison unavailable — {unreadable ? 'the saved review could not be read' : `this diagram was checked before baselines were kept (${reviewed.at})`}. Mark it as checked again to start one.
      </p>
    )
  }

  // A rule switch is a change a reviewer wants said, even when no block moved (the PR review caught
  // a rules-only change reading as "unchanged").
  const count = deltaCountOf(delta)
  return (
    <div className="review-changes">
      <p className={count > 0 ? 'review-changes__line is-changed' : 'review-changes__line'}>
        {count > 0
          ? `Changed since ${reviewed.by}’s review on ${reviewed.at}: ${count} change${count === 1 ? '' : 's'} — ${delta.questions.new.length} new question${delta.questions.new.length === 1 ? '' : 's'}.`
          : `Unchanged since ${reviewed.by}’s review on ${reviewed.at}.`}
      </p>
      {count > 0 && (
        <>
          <button type="button" className="link-button" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? 'Hide changes' : 'Show changes'}
          </button>
          {open && <DeltaGroups delta={delta} />}
          {/* The words a pull request carries (roadmap #175): copied or downloaded, never sent. */}
          <div className="review-changes__actions">
            <button
              type="button"
              className="link-button"
              onClick={() => {
                const before = readSnapshot(baseline!.snapshot, model)
                if (before === undefined) return
                void navigator.clipboard.writeText(changeSummaryOf(before, model, packs)).then(() => useUi.getState().toast('info', 'The change summary is on the clipboard as Markdown.'))
              }}
            >
              Copy PR summary
            </button>
            <button
              type="button"
              className="link-button"
              onClick={() => {
                const before = readSnapshot(baseline!.snapshot, model)
                if (before === undefined) return
                downloadBlob(new Blob([changeSummaryOf(before, model, packs)], { type: 'text/markdown' }), 'architecture-change.md')
              }}
            >
              Download Markdown
            </button>
          </div>
        </>
      )}
    </div>
  )
}

function DeltaGroups({ delta }: { delta: ReviewDelta }) {
  const groups: { title: string; lines: string[] }[] = [
    { title: 'New questions', lines: delta.questions.new },
    { title: 'Questions no longer asked', lines: delta.questions.resolved },
    { title: 'Blocks added', lines: delta.additions.map((name) => `${name} added`) },
    { title: 'Blocks removed', lines: delta.removals.map((name) => `${name} removed`) },
    { title: 'Renamed', lines: delta.renames.map((pair) => `${pair.from} is now ${pair.to}`) },
    { title: 'Connections', lines: delta.connections },
    { title: 'Settings retyped', lines: delta.propertyEdits },
    { title: 'Ownership', lines: delta.ownership },
    { title: 'Rules and policies', lines: delta.ruleChanges },
  ]
  return (
    <ul className="review-changes__groups">
      {groups
        .filter((group) => group.lines.length > 0)
        .map((group) => (
          <li key={group.title}>
            <strong>{group.title}</strong>
            <ul>
              {group.lines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </li>
        ))}
    </ul>
  )
}
