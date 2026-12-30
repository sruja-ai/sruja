import { useEffect, useRef } from 'react'
import { parseTimelineDate, scopeLabelOf, sourceLabelOf } from '../io/timeline.ts'
import type { TimelineRevision } from '../io/timeline.ts'
import type { RevisionDisplay } from './timelineDisplay.ts'

/** Scrollable list of saved and published revisions, revealing a newly saved entry when requested. */
export function TimelineRevisionList({
  revisions,
  displays,
  effectiveFromId,
  effectiveToId,
  hasHistory,
  awayFromPresent,
  revealId,
  onRevealed,
  onOpen,
  onChooseFrom,
  onChooseTo,
}: {
  revisions: readonly TimelineRevision[]
  displays: ReadonlyMap<string, RevisionDisplay>
  effectiveFromId: string | null
  effectiveToId: string
  hasHistory: boolean
  awayFromPresent: boolean
  revealId: string | null
  onRevealed: () => void
  onOpen: (rev: TimelineRevision) => void
  onChooseFrom: (id: string) => void
  onChooseTo: (id: string) => void
}) {
  const listRef = useRef<HTMLOListElement>(null)
  const rowRefs = useRef(new Map<string, HTMLLIElement>())

  useEffect(() => {
    if (!revealId) return
    const el = rowRefs.current.get(revealId)
    const list = listRef.current
    if (!el || !list) return
    const elRect = el.getBoundingClientRect()
    const listRect = list.getBoundingClientRect()
    if (elRect.top < listRect.top) list.scrollTop += elRect.top - listRect.top
    else if (elRect.bottom > listRect.bottom) list.scrollTop += elRect.bottom - listRect.bottom
    onRevealed()
  }, [revealId, revisions, onRevealed])

  return (
    <section aria-label="Versions">
      <h3 className="timeline__heading">Versions ({revisions.length})</h3>
      <ol className="timeline__list" ref={listRef}>
        {revisions.map((rev) => {
          const isFrom = rev.id === effectiveFromId
          const isTo = rev.id === effectiveToId
          const validDate = parseTimelineDate(rev.at) !== null
          const display = displays.get(rev.id)
          const label = display?.label ?? rev.label
          const accessibleName = display?.accessibleName ?? rev.label
          return (
            <li
              key={rev.id}
              ref={(node) => {
                if (node) rowRefs.current.set(rev.id, node)
                else rowRefs.current.delete(rev.id)
              }}
              className={isFrom || isTo ? 'timeline__milestone is-selected' : 'timeline__milestone'}
            >
              <div className="timeline__milestone-head">
                <span className="timeline__label">{label}</span>
                <span className="timeline__badge">{sourceLabelOf(rev.source)}</span>
                {display?.kindBadge && <span className="timeline__badge">{display.kindBadge}</span>}
                {rev.source !== 'local' && <span className="timeline__badge">{scopeLabelOf(rev.scope)}</span>}
              </div>
              <div className="timeline__meta">
                {validDate && rev.at ? (
                  <time dateTime={rev.at}>{display?.date ?? rev.at}</time>
                ) : (
                  <span>Date unavailable</span>
                )}
                {rev.by && <span>by {rev.by}</span>}
              </div>
              {rev.note && <p className="timeline__milestone-note">{rev.note}</p>}
              {rev.summaryLines.length > 0 && (
                <ul className="timeline__summary-lines">
                  {rev.summaryLines.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              )}
              <div className="timeline__actions">
                {rev.openable && (
                  <button
                    type="button"
                    className="button"
                    aria-label={rev.source === 'current' ? undefined : `Open ${accessibleName}`}
                    onClick={() => onOpen(rev)}
                    data-first={rev.source === 'current' && !awayFromPresent ? true : undefined}
                  >
                    {rev.source === 'current' ? 'Back to diagram' : 'Open'}
                  </button>
                )}
                {hasHistory && (
                  <>
                    <button
                      type="button"
                      className={isFrom ? 'button is-active' : 'button'}
                      aria-pressed={isFrom}
                      aria-label={`Compare from ${accessibleName}`}
                      onClick={() => onChooseFrom(rev.id)}
                    >
                      From
                    </button>
                    <button
                      type="button"
                      className={isTo ? 'button is-active' : 'button'}
                      aria-pressed={isTo}
                      aria-label={`Compare to ${accessibleName}`}
                      onClick={() => onChooseTo(rev.id)}
                    >
                      To
                    </button>
                  </>
                )}
              </div>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
