import { useState } from 'react'
import { previewJourney } from '../state/diagramNav.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { playableOf, present, presentationOrigin } from '../state/playback.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { journeySummariesOf } from './overviewJourneys.ts'
import type { DerivedPath, JourneySummary, OverviewWords } from './overviewJourneys.ts'
import type { OverviewTarget } from './systemOverview.ts'
import type { StoredDiagram } from '../io/storage.ts'

/*
 * Recorded journeys play from the list or open in Flows for editing.
 * Inferred paths open the drawings their hops come from.
 */

/** Opens a recorded journey: on the diagram that records it, chosen in the Flows tab, with its first
    beat lit on the canvas — the same way any scenario is opened from the Flows tab itself. */
async function followJourney(journey: { diagramId: string; flowId: string }): Promise<void> {
  await useDiagrams.getState().open(journey.diagramId)
  previewJourney(journey.diagramId, journey.flowId)
}

// Overview unmounts for playback, so its replacement button restores focus on return.
let journeyFocus: { key: string; clear: () => void } | null = null

async function playJourney(journey: JourneySummary, key: string): Promise<void> {
  const origin = presentationOrigin()
  if (origin.diagramId !== journey.diagramId || !useDiagram.getState().putOnScreen) {
    await useDiagrams.getState().open(journey.diagramId, { history: 'none' })
  }
  const { overview, overviewTab, presenting } = useUi.getState()
  if (!overview || overviewTab !== 'journeys' || presenting || useDiagrams.getState().id !== journey.diagramId) return
  if (!playableOf(useDiagram.getState().model).some((flow) => flow.id === journey.flowId)) return
  present(journey.flowId, origin)
  if (typeof document === 'undefined' || !useUi.getState().presenting) return

  journeyFocus?.clear()
  const unsubscribe = useUi.subscribe((state) => {
    if (!state.overview || state.overviewTab !== 'journeys') clear()
  })
  function clear() {
    unsubscribe()
    journeyFocus = null
  }
  journeyFocus = { key, clear }
}

export function OverviewJourneys({
  members,
  words,
  derived,
  openPath,
  onOpen,
}: {
  members: readonly StoredDiagram[]
  words: OverviewWords
  derived: readonly DerivedPath[]
  /** The traced path the reader asked for from the first screen, opened as they land here. */
  openPath: string | null
  onOpen: (target: OverviewTarget) => void
}) {
  const summaries = journeySummariesOf(members, words)
  const recorded = summaries.length > 0

  if (recorded) return <JourneyList summaries={summaries} neutral={!words.chosen} />
  if (derived.length > 0) {
    return (
      <>
        <p className="overview__note">No journeys are recorded. These are traced from the drawn connections, so read them as a sketch of a way through, not as a run.</p>
        <DerivedList derived={derived} openPath={openPath} onOpen={onOpen} />
      </>
    )
  }
  return <p className="overview__note">No journeys are recorded, and no way through is drawn to trace.</p>
}

/** The recorded scenarios, with separate controls for playback and editing. */
function JourneyList({ summaries, neutral }: { summaries: readonly JourneySummary[]; neutral: boolean }) {
  return (
    <ul className="overview__journeys">
      {summaries.map((journey) => {
        const key = JSON.stringify([journey.diagramId, journey.flowId])
        return (
          <li key={key} className="overview__journey">
            <button
              type="button"
              className="overview__journey-open"
              aria-label={`Play ${journey.name}`}
              disabled={journey.steps === 0}
              onClick={() => void playJourney(journey, key)}
              ref={(button) => {
                if (button && !useUi.getState().presenting && journeyFocus?.key === key) {
                  journeyFocus.clear()
                  button.focus()
                }
              }}
            >
              <span className="overview__journey-name">{journey.name}</span>
              <span className="overview__journey-said">
                {journey.diagramName} · {journey.steps} step{journey.steps === 1 ? '' : 's'}
                {journey.variants > 0 ? ` · ${journey.variants} variant${journey.variants === 1 ? '' : 's'}` : ''}
              </span>
              {(journey.start !== null || journey.outcome !== null) && (
                <span className="overview__journey-arc">
                  {journey.start !== null ? <span className="overview__journey-start">{journey.start}</span> : null}
                  {journey.start !== null && journey.outcome !== null && <span aria-hidden="true"> → </span>}
                  {journey.outcome !== null ? <span className="overview__journey-outcome">{journey.outcome}</span> : null}
                </span>
              )}
            </button>
            <button type="button" className="overview__choose" aria-label={`Edit ${journey.name}`} onClick={() => void followJourney(journey)}>
              Edit
            </button>
            {neutral && <span className="overview__journey-order">in drawing order</span>}
          </li>
        )
      })}
    </ul>
  )
}

/** The traced paths: each opens its hops, and each hop opens the drawing it is drawn in. */
function DerivedList({ derived, openPath, onOpen }: { derived: readonly DerivedPath[]; openPath: string | null; onOpen: (target: OverviewTarget) => void }) {
  // The path the first screen asked for stands open as the reader lands here.
  const [shown, setShown] = useState<string | null>(openPath)

  return (
    <ul className="overview__journeys">
      {derived.map((path) => {
        const said = path.hops.map((hop) => hop.to).join(' → ')
        const open = shown === path.id
        return (
          <li key={path.id} className="overview__journey">
            <button
              type="button"
              className="overview__journey-open"
              aria-expanded={open}
              onClick={() => setShown(open ? null : path.id)}
            >
              <span className="overview__journey-name">{path.hops.map((hop) => hop.from).at(0)}</span>
              <span className="overview__journey-said">
                {said} · traced, not recorded
              </span>
            </button>
            {open && (
              <ol className="overview__hops">
                {path.hops.map((hop, at) => (
                  <li key={`${at}:${hop.from}:${hop.to}`} className="overview__hop">
                    <span className="overview__hop-said">
                      {hop.from} {hop.label !== null && <span className="overview__hop-label">— {hop.label} →</span>} {hop.to}
                    </span>
                    {hop.diagramId !== '' && (
                      <button type="button" className="overview__hop-open" onClick={() => onOpen({ diagramId: hop.diagramId, ...(hop.toBlockId === null ? {} : { blockId: hop.toBlockId }) })}>
                        Open where it is drawn
                      </button>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </li>
        )
      })}
    </ul>
  )
}

/** The journeys of the first tab, as cards: what it is, how long it runs, where it ends. The chosen
    ones when a maintainer chose any; otherwise the first few of the recordings, said as such. A
    system that records nothing shows the ways through traced from the drawing, said to be traced. */
export function OverviewKeyJourneys({
  members,
  words,
  traced,
  onSeeAll,
}: {
  members: readonly StoredDiagram[]
  words: OverviewWords
  traced: readonly DerivedPath[]
  /** Asks the page to show the Journeys tab, with the traced path named when one is meant. */
  onSeeAll: (pathId?: string) => void
}) {
  const summaries = journeySummariesOf(members, words)
  const shown = (words.chosen ? summaries : summaries.slice(0, 3)).slice(0, words.chosen ? summaries.length : 3)

  if (shown.length === 0) {
    if (traced.length === 0) return <p className="overview__note">No journeys are recorded yet, and no way through is drawn to trace.</p>
    // Nothing recorded: the ways through traced from the drawing stand as cards too, said on every
    // one of them to be derived — a sketch of a way through, never a run.
    return (
      <>
        <ul className="overview__cards">
          {traced.slice(0, 3).map((path) => (
            <li key={path.id}>
              <button type="button" className="overview__card" onClick={() => onSeeAll(path.id)}>
                <span className="overview__card-name">{path.hops.map((hop) => hop.from).at(0)}</span>
                <span className="overview__card-said">{path.hops.map((hop) => hop.to).join(' → ')}</span>
                <span className="overview__card-badge">Derived · traced from the drawing</span>
                <span className="overview__card-go" aria-hidden="true">
                  See the hops →
                </span>
              </button>
            </li>
          ))}
        </ul>
        {traced.length > 3 && (
          <button type="button" className="overview__choose" onClick={() => onSeeAll()}>
            All {traced.length} traced ways
          </button>
        )}
      </>
    )
  }

  return (
    <>
      <ul className="overview__cards">
        {shown.map((journey) => (
          <li key={`${journey.diagramId}:${journey.flowId}`}>
            <button type="button" className="overview__card" onClick={() => void followJourney(journey)}>
              <span className="overview__card-name">{journey.name}</span>
              <span className="overview__card-said">
                {journey.steps} step{journey.steps === 1 ? '' : 's'}
                {journey.variants > 0 ? ` · ${journey.variants} variant${journey.variants === 1 ? '' : 's'}` : ''} · {journey.diagramName}
              </span>
              {(journey.start !== null || journey.outcome !== null) && (
                <span className="overview__card-arc">
                  {journey.start ?? ''}
                  {journey.start !== null && journey.outcome !== null && <span aria-hidden="true"> → </span>}
                  {journey.outcome ?? ''}
                </span>
              )}
              <span className="overview__card-go" aria-hidden="true">
                Open the journey →
              </span>
            </button>
          </li>
        ))}
      </ul>
      {summaries.length > shown.length && (
        <button type="button" className="overview__choose" onClick={() => onSeeAll()}>
          All {summaries.length} journeys
        </button>
      )}
    </>
  )
}

