import { ArrowDown, ArrowUp, X } from 'lucide-react'
import type { OverviewJourneyRef, OverviewMeta } from '../model/types.ts'
import { setSystemOverview } from '../state/overviewWrite.ts'
import { useUi } from '../state/ui.ts'
import { TextField } from './fields.tsx'
import { IconButton } from './IconButton.tsx'
import { overviewWordsOf, recordedJourneysOf } from './systemOverview.ts'
import type { OverviewJourney, OverviewTarget, OverviewWords } from './systemOverview.ts'
import type { StoredDiagram } from '../io/storage.ts'

/*
 * What the system is for, as the overview says it: the purpose a maintainer wrote, the people the
 * context draws, and the journeys that stand for the outcomes. What nobody wrote stays unknown on
 * screen — no note, no count and no first scenario is promoted into a mission. In view-friendly
 * mode the same summary is there to read, with the writing put away.
 */

export function OverviewPurpose({
  members,
  audiences,
  viewOnly,
  onOpen,
}: {
  members: readonly StoredDiagram[]
  /** The people the context draws, as the audiences of the summary. */
  audiences: readonly string[]
  viewOnly: boolean
  onOpen: (target: OverviewTarget) => void
}) {
  const words = overviewWordsOf(members)
  const all = recordedJourneysOf(members)
  const openJourney = (journey: OverviewJourney) => onOpen({ diagramId: journey.diagramId })

  return (
    <section className="overview__section" aria-labelledby="overview-purpose-heading">
      <h3 className="overview__heading" id="overview-purpose-heading">
        What it is for
      </h3>
      {words.purpose !== null ? <p className="overview__purpose">{words.purpose}</p> : <p className="overview__note">The purpose is not written down yet.</p>}
      {audiences.length > 0 && <p className="overview__note">{`Who it is for, as the context draws them: ${audiences.join(', ')}.`}</p>}

      {words.chosen ? <JourneyList heading="Outcomes, in the order chosen for them" journeys={words.journeys} onOpen={openJourney} /> : <JourneyList heading="Journeys recorded, in drawing order" journeys={words.journeys} onOpen={openJourney} />}

      {!viewOnly && <PurposeEditor key={words.purpose ?? ''} words={words} all={all} />}
    </section>
  )
}

/** The journeys as ways in: each opens the diagram that records it. */
function JourneyList({ heading, journeys, onOpen }: { heading: string; journeys: readonly OverviewJourney[]; onOpen: (journey: OverviewJourney) => void }) {
  return (
    <div className="overview__participants">
      <h4 className="overview__subheading">{heading}</h4>
      {journeys.length === 0 ? (
        <p className="overview__note">No journeys are recorded yet.</p>
      ) : (
        <ul className="overview__participant-list">
          {journeys.map((journey) => (
            <li key={`${journey.diagramId}:${journey.flowId}`}>
              <button type="button" className="overview__participant" onClick={() => onOpen(journey)}>
                {journey.name}
                <span className="overview__participant-how">{journey.diagramName}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** The maintainer's controls: correcting the purpose, and choosing the journeys and their order.
    The purpose saves the way text fields do here — when the field is left, or Enter is pressed. */
function PurposeEditor({ words, all }: { words: OverviewWords; all: readonly OverviewJourney[] }) {
  const savePurpose = (next: string) => {
    const said = next.trim()
    setSystemOverview(metaWith(words, { purpose: said === '' ? undefined : said }))
    useUi.getState().toast('info', said === '' ? 'The purpose is taken out.' : "The purpose is saved on the system's top diagram.")
  }

  const choose = (journey: OverviewJourney) => {
    const next = [...journeyRefsOf(words), { diagram: journey.diagramId, flow: journey.flowId }]
    setSystemOverview(metaWith(words, { journeys: next }))
  }
  const takeOut = (journey: OverviewJourney) => {
    setSystemOverview(metaWith(words, { journeys: journeyRefsOf(words).filter((ref) => !(ref.diagram === journey.diagramId && ref.flow === journey.flowId)) }))
  }
  const move = (journey: OverviewJourney, by: -1 | 1) => {
    const refs = journeyRefsOf(words)
    const at = refs.findIndex((ref) => ref.diagram === journey.diagramId && ref.flow === journey.flowId)
    const other = at + by
    if (at === -1 || other < 0 || other >= refs.length) return
    const moved = [...refs]
    const hold = moved[at]!
    moved[at] = moved[other]!
    moved[other] = hold
    setSystemOverview(metaWith(words, { journeys: moved }))
  }

  const chosenKeys = new Set(words.journeys.map((one) => `${one.diagramId}:${one.flowId}`))
  const rest = all.filter((one) => !chosenKeys.has(`${one.diagramId}:${one.flowId}`))

  return (
    <div className="overview__editor">
      <TextField
        label="The system's purpose, in a sentence"
        value={words.purpose ?? ''}
        hint="Saved when you leave the field or press Enter. Emptying it says the purpose is unknown."
        onChange={savePurpose}
      />
      <div className="overview__participants">
        <h4 className="overview__subheading">Journeys chosen to stand for the outcomes</h4>
        {words.journeys.length === 0 ? (
          <p className="overview__note">None chosen. Every recorded journey is told in drawing order until some are.</p>
        ) : (
          <ul className="overview__chosen">
            {words.journeys.map((journey) => (
              <li key={`${journey.diagramId}:${journey.flowId}`} className="overview__chosen-row">
                <span className="overview__chosen-name">
                  {journey.name} <span className="overview__participant-how">{journey.diagramName}</span>
                </span>
                <span className="overview__chosen-tools">
                  <IconButton label={`Move "${journey.name}" earlier`} onClick={() => move(journey, -1)}>
                    <ArrowUp size={14} />
                  </IconButton>
                  <IconButton label={`Move "${journey.name}" later`} onClick={() => move(journey, 1)}>
                    <ArrowDown size={14} />
                  </IconButton>
                  <IconButton label={`Take "${journey.name}" out`} onClick={() => takeOut(journey)}>
                    <X size={14} />
                  </IconButton>
                </span>
              </li>
            ))}
          </ul>
        )}
        {rest.length > 0 && (
          <p className="overview__note">
            Not chosen:{' '}
            {rest.map((journey) => (
              <span key={`${journey.diagramId}:${journey.flowId}`}>
                <button type="button" className="overview__choose" onClick={() => choose(journey)}>
                  {journey.name}
                </button>{' '}
              </span>
            ))}
          </p>
        )}
      </div>
    </div>
  )
}

/** The journeys the words name now, as references. */
function journeyRefsOf(words: OverviewWords): OverviewJourneyRef[] {
  return words.journeys.map((one) => ({ diagram: one.diagramId, flow: one.flowId }))
}

/** The words with one part replaced, keeping the other as it is. */
function metaWith(words: OverviewWords, part: { purpose?: string; journeys?: OverviewJourneyRef[] }): OverviewMeta | undefined {
  const meta: OverviewMeta = {}
  const purpose = 'purpose' in part ? part.purpose : (words.purpose ?? undefined)
  const journeys = 'journeys' in part ? part.journeys : journeyRefsOf(words)
  if (purpose !== undefined) meta.purpose = purpose
  if (journeys !== undefined && journeys.length > 0) meta.journeys = journeys
  return meta
}
