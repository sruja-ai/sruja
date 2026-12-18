import { useState } from 'react'
import { flowsOf, stepsOf } from '../model/flows.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { journeySummariesOf } from './overviewJourneys.ts'
import type { DerivedPath, JourneySummary, OverviewWords } from './overviewJourneys.ts'
import type { OverviewTarget } from './systemOverview.ts'
import type { StoredDiagram } from '../io/storage.ts'

/*
 * How the system works for the people who use it: the scenarios its diagrams record, each opening
 * into the Flows tab and the canvas the way any scenario is opened there — and, for a system that
 * records none, a few paths traced from the drawn connections, said to be inferred, each hop
 * opening the drawing it is drawn in. A traced path is never saved as a scenario and never plays.
 */

export function OverviewJourneys({
  members,
  words,
  derived,
  onOpen,
}: {
  members: readonly StoredDiagram[]
  words: OverviewWords
  derived: readonly DerivedPath[]
  onOpen: (target: OverviewTarget) => void
}) {
  const summaries = journeySummariesOf(members, words)
  const recorded = summaries.length > 0

  return (
    <section className="overview__section" aria-labelledby="overview-journeys-heading">
      <h3 className="overview__heading" id="overview-journeys-heading">
        {words.chosen ? 'How it works, for the people who use it' : 'How it works'}
      </h3>
      {recorded ? (
        <JourneyList summaries={summaries} neutral={!words.chosen} />
      ) : derived.length > 0 ? (
        <>
          <p className="overview__note">
            No journeys are recorded. These are traced from the drawn connections, so read them as a sketch of a way through, not as a run.
          </p>
          <DerivedList derived={derived} onOpen={onOpen} />
        </>
      ) : (
        <p className="overview__note">No journeys are recorded, and no way through is drawn to trace.</p>
      )}
    </section>
  )
}

/** The recorded scenarios, each a way into the Flows tab and the canvas, as any scenario opens. */
function JourneyList({ summaries, neutral }: { summaries: readonly JourneySummary[]; neutral: boolean }) {
  const follow = async (journey: JourneySummary) => {
    useUi.getState().setOverview(false)
    await useDiagrams.getState().open(journey.diagramId)
    if (useDiagrams.getState().id !== journey.diagramId) return
    // The Flows tab is where a scenario lives: chosen there, with its first beat lit on the canvas.
    if (!useUi.getState().panelOpen) useUi.getState().togglePanel()
    useUi.getState().setTab('flows')
    useUi.getState().setFlow(journey.flowId)
    // The landing has the diagram's model on the canvas: its first beat lights, and the Flows tab
    // lists the whole telling, variants included.
    const model = useDiagram.getState().model
    if (useDiagrams.getState().id === journey.diagramId) {
      const flow = flowsOf(model).find((own) => own.id === journey.flowId)
      const first = flow ? stepsOf(model, flow)[0] : undefined
      if (first) useUi.getState().setStep(first.id)
    }
  }

  return (
    <ul className="overview__journeys">
      {summaries.map((journey) => (
        <li key={`${journey.diagramId}:${journey.flowId}`} className="overview__journey">
          <button type="button" className="overview__journey-open" onClick={() => void follow(journey)}>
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
          {neutral && <span className="overview__journey-order">in drawing order</span>}
        </li>
      ))}
    </ul>
  )
}

/** The traced paths: each opens its hops, and each hop opens the drawing it is drawn in. */
function DerivedList({ derived, onOpen }: { derived: readonly DerivedPath[]; onOpen: (target: OverviewTarget) => void }) {
  const [shown, setShown] = useState<string | null>(null)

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
