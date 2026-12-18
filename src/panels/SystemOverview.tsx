import { ChevronDown, ChevronRight } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { packRegistry } from '../packs/appRegistry.ts'
import { LEVEL_LABEL } from '../model/levels.ts'
import type { Model } from '../model/types.ts'
import type { StoredDiagram } from '../io/storage.ts'
import type { SystemReview } from '../io/systemReview.ts'
import { diagramsWithLive, useDiagrams, useDiagramsKept, useSystemsKept } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useSystemReview } from '../state/systemReview.ts'
import { usePacksReady } from '../state/packsReady.ts'
import { useUi } from '../state/ui.ts'
import { Dialog } from './Dialog.tsx'
import { OverviewContextMap } from './OverviewContextMap.tsx'
import { OverviewJourneys } from './OverviewJourneys.tsx'
import { OverviewOps } from './OverviewOps.tsx'
import { OverviewPurpose } from './OverviewPurpose.tsx'
import { questionRowsOf } from './overviewOps.ts'
import { derivedPathsOf, overviewWordsOf, recordsJourneysOf, recordedJourneysOf } from './overviewJourneys.ts'
import { blockRowsOf, overviewDataOf, systemContextOf } from './systemOverview.ts'
import type { OverviewBlockRow, OverviewDiagramRow, OverviewSystem, OverviewTarget, SystemContext } from './systemOverview.ts'

/*
 * The system overview: one view that stands over the editor, with the whole system of the diagram
 * on show — the context around it, and its diagrams from the top down to the parts. It reads what
 * is kept plus the edits on screen, and it writes nothing: closing it leaves the drawing, the
 * unsaved edits, the selection and the view exactly as they were.
 */

/** The one reading of the system the overview shows, shared by every part of it. */
export function SystemOverview() {
  const overview = useUi((state) => state.overview)
  const openId = useDiagrams((state) => state.id)
  const openName = useDiagrams((state) => state.name)
  const model = useDiagram((state) => state.model)
  const kept = useDiagramsKept()
  const systems = useSystemsKept()
  const review = useSystemReview(overview)
  const viewOnly = useUi((state) => state.viewOnly)
  // A kept diagram that lists a bundled pack may be read before the pack arrives, as the review
  // and the map are; when the registry has everything, the reading happens again.
  const packsReady = usePacksReady()

  const read = useMemo(() => {
    void packsReady
    const members = diagramsWithLive(openId, model, kept, openName)
    const own = members.find((diagram) => diagram.id === openId)
    const systemName = own === undefined ? undefined : systems[own.systemId]?.name
    const data = overviewDataOf(members, openId === '' ? null : openId, { systemName, questionsOf: (diagram) => review.own.get(diagram.id) ?? 0 })
    if (!data) return null
    const context = systemContextOf(data.members, (one) => packRegistry.activeFor(one.packs).packs)
    return { ...data, context }
  }, [openId, openName, model, kept, systems, review, packsReady])

  if (!overview) return null
  const close = () => useUi.getState().setOverview(false)

  return (
    <Dialog title="System overview" onClose={close} wide>
      {read === null ? (
        <p className="overview__empty">Open a diagram, and the system it belongs to is read here: who uses it, what it reaches, and every diagram beneath it.</p>
      ) : (
        <OverviewBody system={read.system} context={read.context} members={read.members} review={review} viewOnly={viewOnly} onOpen={go} />
      )}
    </Dialog>
  )
}

/** Lands the reader on a diagram, or on a block inside one, and puts the overview away. The opening
    is the browser's own: one entry pushed, as a move of the reader's own is. */
function go(target: OverviewTarget): void {
  useUi.getState().setOverview(false)
  void useDiagrams.getState().open(target.diagramId, target.blockId === undefined ? undefined : { pick: target.blockId })
}

function OverviewBody({
  system,
  context,
  members,
  review,
  viewOnly,
  onOpen,
}: {
  system: OverviewSystem
  context: SystemContext
  members: readonly StoredDiagram[]
  review: SystemReview
  viewOnly: boolean
  onOpen: (target: OverviewTarget) => void
}) {
  const using = context.participants.filter((one) => one.role === 'person' || one.role === 'client')
  const outside = context.participants.filter((one) => one.role === 'external')
  const alone = context.participants.filter((one) => one.unconnected)
  const words = overviewWordsOf(members)
  const recorded = recordsJourneysOf(members)
  const traced = recorded ? [] : derivedPathsOf(context.participants, context.relations)
  const questions = questionRowsOf(review.diagrams, members)

  const said = `${system.name} · ${system.diagrams.length} diagram${system.diagrams.length === 1 ? '' : 's'} · ${system.blocks} part${system.blocks === 1 ? '' : 's'} · ${system.questions} open question${system.questions === 1 ? '' : 's'}`

  return (
    <div className="overview">
      <p className="overview__line">{said}</p>

      <OverviewPurpose words={words} all={recordedJourneysOf(members)} audiences={using.filter((one) => one.role === 'person').map((one) => one.name)} viewOnly={viewOnly} />

      {context.participants.length > 1 ? (
        <OverviewSection id="context" heading="Where it sits" said={context.authored ? 'from the level 1 drawing' : 'derived — no level 1 is drawn'} open>
          <p className="overview__note">
            {context.authored
              ? 'From the system context drawn at level 1.'
              : 'No system context is drawn. This is derived from the diagrams of the system, so read it as a sketch of who reaches in and what stands outside.'}
          </p>
          <OverviewContextMap context={context} systemName={system.name} />
          {using.length > 0 && (
            <ParticipantList heading="People and their apps" said="reach in" list={using} onOpen={onOpen} />
          )}
          {outside.length > 0 && <ParticipantList heading="Outside systems" said="stands outside" list={outside} onOpen={onOpen} />}
          {alone.length > 0 && (
            <p className="overview__note">Drawn with no connection to anything: {alone.map((one) => one.name).join(', ')}.</p>
          )}
          {context.unshown.length > 0 && (
            <ParticipantList heading="In the rest of the system, not named by the context" said="drawn deeper in" list={context.unshown} onOpen={onOpen} />
          )}
        </OverviewSection>
      ) : (
        <p className="overview__empty">
          {system.blocks === 0 ? 'Nothing is drawn yet. The blocks you add are counted here, and the context around them is drawn.' : 'No people, apps or outside systems are drawn yet.'}
        </p>
      )}

      <OverviewSection
        id="journeys"
        heading="How it works"
        said={
          recorded
            ? `${words.journeys.length} journey${words.journeys.length === 1 ? '' : 's'} recorded${words.chosen ? '' : ' · in drawing order'}`
            : traced.length > 0
              ? `none recorded · ${traced.length} way${traced.length === 1 ? '' : 's'} through traced from the drawing`
              : 'none recorded'
        }
      >
        <OverviewJourneys members={members} words={words} derived={traced} onOpen={onOpen} />
      </OverviewSection>

      <OverviewSection
        id="ops"
        heading="Who owns it, and what deserves a look"
        said={
          questions.length === 0
            ? 'no questions waiting'
            : `${questions.length} question${questions.length === 1 ? '' : 's'} waiting · ${review.total} place${review.total === 1 ? '' : 's'} asked about`
        }
      >
        <OverviewOps members={members} review={review} focusId={system.currentDiagramId} />
      </OverviewSection>

      <OverviewSection id="diagrams" heading="Diagrams, from the whole system to its parts" said={`${system.diagrams.length} diagram${system.diagrams.length === 1 ? '' : 's'} · ${system.blocks} part${system.blocks === 1 ? '' : 's'}`}>
        <ol className="overview__diagrams">
          {system.diagrams.map((row) => (
            <DiagramRow key={row.id} row={row} members={members} current={row.id === system.currentDiagramId} onOpen={onOpen} />
          ))}
        </ol>
      </OverviewSection>
    </div>
  )
}

/** One foldable part of the overview: its heading and a line of what is inside stand always; the
    body is one ask away. The context starts open — it is the shared starting point — the rest wait. */
function OverviewSection({
  id,
  heading,
  said,
  open = false,
  children,
}: {
  id: string
  heading: string
  said: string
  open?: boolean
  children: ReactNode
}) {
  const [shown, setShown] = useState(open)
  const headingId = `overview-${id}-heading`
  const bodyId = `overview-${id}-body`
  return (
    <section className="overview__section" aria-labelledby={headingId}>
      <h3 className="overview__heading">
        <button type="button" className="overview__disclose" aria-expanded={shown} aria-controls={bodyId} onClick={() => setShown((at) => !at)}>
          {shown ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
          {heading}
        </button>
        <span className="overview__section-said">{said}</span>
      </h3>
      {shown && (
        <div className="overview__section-body" id={bodyId}>
          {children}
        </div>
      )}
    </section>
  )
}

/** One row of people, apps or outside systems, each opening the drawing it is named in. */
function ParticipantList({
  heading,
  said,
  list,
  onOpen,
}: {
  heading: string
  said: string
  list: readonly { id: string; name: string; indirect: boolean; target: OverviewTarget | null }[]
  onOpen: (target: OverviewTarget) => void
}) {
  return (
    <div className="overview__participants">
      <h4 className="overview__subheading">{heading}</h4>
      <ul className="overview__participant-list">
        {list.map((one) => (
          <li key={one.id}>
            {one.target ? (
              <button
                type="button"
                className="overview__participant"
                onClick={() => {
                  if (one.target) onOpen(one.target)
                }}
              >
                {one.name}
                <span className="overview__participant-how">{one.indirect ? 'through another' : said}</span>
              </button>
            ) : (
              <span className="overview__participant">{one.name}</span>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** One diagram of the system: its name and level, its counts, and its blocks one ask away. */
function DiagramRow({
  row,
  members,
  current,
  onOpen,
}: {
  row: OverviewDiagramRow
  members: readonly { id: string; model: Model }[]
  current: boolean
  onOpen: (target: OverviewTarget) => void
}) {
  const [shown, setShown] = useState(false)
  const diagram = members.find((one) => one.id === row.id)
  const blocks = useMemo(() => (diagram ? blockRowsOf(diagram.model, packRegistry.activeFor(diagram.model.packs).packs) : []), [diagram])

  return (
    <li className="overview__diagram" aria-level={row.depth + 1} style={{ paddingInlineStart: `calc(var(--space-8) + ${row.depth * 20}px)` }}>
      <div className="overview__diagram-row">
        <button
          type="button"
          className="overview__diagram-name"
          aria-current={current || undefined}
          title={`Open "${row.name}"`}
          onClick={() => onOpen({ diagramId: row.id })}
        >
          {row.name}
          {row.level !== undefined && <span className="overview__level">{LEVEL_LABEL[row.level]}</span>}
          {current && <span className="overview__here">on screen</span>}
        </button>
        <span className="overview__counts">
          {`${row.blocks} part${row.blocks === 1 ? '' : 's'}${row.questions > 0 ? ` · ${row.questions} open question${row.questions === 1 ? '' : 's'}` : ''}`}
        </span>
        {blocks.length > 0 && (
          <button
            type="button"
            className="overview__fold"
            aria-expanded={shown}
            aria-label={shown ? `Hide the parts of "${row.name}"` : `Show the parts of "${row.name}"`}
            onClick={() => setShown((at) => !at)}
          >
            {shown ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
          </button>
        )}
      </div>
      {shown && <BlockList diagramId={row.id} blocks={blocks} onOpen={onOpen} />}
    </li>
  )
}

/** The parts of one diagram, in reading order, each opening the diagram with that block picked. */
function BlockList({ diagramId, blocks, onOpen }: { diagramId: string; blocks: readonly OverviewBlockRow[]; onOpen: (target: OverviewTarget) => void }) {
  return (
    <ul className="overview__blocks">
      {blocks.map((block) => (
        <li key={block.id}>
          <button type="button" className="overview__block" title={`Open "${block.name}"`} onClick={() => onOpen({ diagramId, blockId: block.id })}>
            {block.name}
            <span className="overview__block-type">{block.typeLabel}</span>
            {block.opens !== undefined && <span className="overview__block-opens">has a drawing inside</span>}
          </button>
        </li>
      ))}
    </ul>
  )
}
