import { ArchitectureOverview } from './ArchitectureOverview.tsx'
import { ChangesPanel } from './ChangesPanel.tsx'
import type { ReactNode } from 'react'
import { questionWords } from '../io/reviewCounts.ts'
import { AllSystemsLink } from './LensSwitch.tsx'
import { ArrowRight, ChevronDown, ChevronRight, Pencil } from 'lucide-react'
import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { packRegistry } from '../packs/appRegistry.ts'
import { LEVEL_LABEL } from '../model/levels.ts'
import type { StoredDiagram } from '../io/storage.ts'
import { diagramsWithLive, useDiagrams, useDiagramsKept, useSystemsKept } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useSystemReview } from '../state/systemReview.ts'
import { usePacksReady } from '../state/packsReady.ts'
import { useUi } from '../state/ui.ts'
import { lazyPart } from './lazyPart.ts'
import { ContextCards } from './ContextCards.tsx'
import { OverviewContextMap } from './OverviewContextMap.tsx'
import { OverviewEditor } from './OverviewEditor.tsx'
import { OverviewJourneys, OverviewKeyJourneys } from './OverviewJourneys.tsx'
import { OverviewConcerns } from './OverviewConcerns.tsx'
import { OverviewOwnership, OverviewReview } from './OverviewOps.tsx'
import { backToDiagram, openOverviewTab, revealSelectedTab, TABS, walkTabs } from './overviewTabs.ts'
import { useHorizontalScrollCue } from './scrollCue.ts'
import { derivedPathsOf, overviewWordsOf, recordsJourneysOf, recordedJourneysOf } from './overviewJourneys.ts'
import type { OverviewWords } from './overviewJourneys.ts'
import { blockRowsOf, overviewDataOf, systemContextOf } from './systemOverview.ts'
import type { OverviewBlockRow, OverviewDiagramRow, OverviewSystem, OverviewTarget, SystemContext } from './systemOverview.ts'
import './overview.css'

const DependantSystems = import.meta.env.VITE_DEPENDANTS === '1' ? lazyPart(() => import('./DependantSystems.tsx').then((part) => ({ default: part.DependantSystems }))) : null

/*
 * The system overview: the whole page below the top bar, in place of the drawing, with the drawing
 * one clear switch away. It answers three questions at a glance — what the system is for, who and
 * what surrounds it, how an important journey runs — and holds the deeper parts (every journey, the
 * diagrams and their parts, ownership, the waiting questions) one tab away. It reads what is kept
 * plus the edits on screen, and it writes nothing: switching back leaves the drawing, the unsaved
 * edits, the selection and the view exactly as they were.
 */

/** The one reading of the system the overview shows, shared by every part of it. */
export function SystemOverview({ tour }: { tour?: ReactNode } = {}) {
  const openId = useDiagrams((state) => state.id)
  const openName = useDiagrams((state) => state.name)
  const model = useDiagram((state) => state.model)
  const kept = useDiagramsKept()
  const systems = useSystemsKept()
  const review = useSystemReview(true)
  // A kept diagram that lists a bundled pack may be read before the pack arrives, as the review
  // and the map are; when the registry has everything, the reading happens again.
  const packsReady = usePacksReady()
  const page = useRef<HTMLElement>(null)
  const tabCue = useHorizontalScrollCue<HTMLDivElement>(String(review.total))
  const tabRow = tabCue.ref
  const tab = useUi((state) => state.overviewTab)
  const [writing, setWriting] = useState(false)
  const [journeysPath, setJourneysPath] = useState<string | null>(null)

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

  // The page takes the focus when it arrives, so a keyboard reader starts at its head, unless a sheet was opened while the
  // page was still loading; Escape stands for the switch back, as long as no sheet of its own is open to answer first.
  useEffect(() => {
    const isSheetOpen = () => document.querySelector('[role="dialog"], .popover') !== null
    if (!document.activeElement?.closest('.diagram-sidebar') && page.current && !page.current.contains(document.activeElement) && !isSheetOpen()) page.current.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if (isSheetOpen()) return
      backToDiagram()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  // On a narrow page the row of tabs is wider than the screen, so the one that is on is brought into sight.
  useEffect(() => {
    if (tabRow.current) revealSelectedTab(tabRow.current)
  }, [tab, tabRow])

/** Shows the Journeys tab, with the traced path named opened as the reader lands. */
  const seeJourneys = (pathId?: string): void => {
    setJourneysPath(pathId ?? null)
    openOverviewTab('journeys')
  }

  if (read === null) {
    return (
      <main className="ovpage" ref={page} tabIndex={-1} aria-label="System overview">
        <div className="ovpage__scroll">
          <AllSystemsLink />
          <p className="overview__empty">Open a diagram, and the system it belongs to is read here: who uses it, what it reaches, and every diagram beneath it.</p>
        </div>
      </main>
    )
  }

  const { system, context, members } = read
  const words = overviewWordsOf(members)
  const recorded = recordsJourneysOf(members)
  const traced = recorded ? [] : derivedPathsOf(context.participants, context.relations)
  const count = recorded ? words.journeys.length : traced.length
  const total = recorded && words.chosen ? recordedJourneysOf(members).length : null
  const fullCount = total === null ? `${count} ${recorded ? 'recorded' : 'traced'}` : `${count} of ${total} recorded`
  // A new system names its first diagram "<system> overview", which only repeats the heading.
  const diagramNameRepeatsHeading = openName === system.name || openName === `${system.name} overview`

  return (
    <main className="ovpage" ref={page} tabIndex={-1} aria-label="System overview">
      <div className="ovpage__scroll">
        <header className="ovpage__head">
          <div className="ovpage__head-main">
            <h2 className="ovpage__name">{system.name}</h2>
            {words.purpose !== null ? (
              <p className="ovpage__purpose">{words.purpose}</p>
            ) : (
              <p className="ovpage__purpose ovpage__purpose--unknown">What this system is for is not written down yet.</p>
            )}
            {/* Offered in view-only mode too, which a phone starts in: that mode guards the drawing, and these words have a sheet of their own. */}
            <button type="button" className="ovpage__improve" onClick={() => setWriting(true)}>
              <Pencil size={14} aria-hidden="true" />
              {words.purpose === null ? 'Write what it is for' : 'Improve this'}
            </button>
          </div>
          {/* This button only returns to the drawing, so it is named for the return and the diagram it returns to,
              never for the edit the bar's own button starts. */}
          <div className="ovpage__destinations">
            <AllSystemsLink />
            <button type="button" className="ovpage__switch" aria-label={`Resume diagram ${openName}`} onClick={backToDiagram}>
              <span>Resume diagram</span>
              {!diagramNameRepeatsHeading && <strong>{openName}</strong>}
              <ArrowRight size={16} aria-hidden="true" />
            </button>
          </div>
        </header>

        {tour}
        <div className={['ovpage__tabs-wrap', tabCue.left && 'is-more-left', tabCue.right && 'is-more-right'].filter(Boolean).join(' ')}>
          <div ref={tabRow} className="ovpage__tabs" role="tablist" aria-label="Parts of the overview" onKeyDown={(event) => walkTabs(event, tab)}>
            {TABS.map((one) => (
              <button
                key={one.id}
                type="button"
                role="tab"
                id={`overview-tab-${one.id}`}
                aria-label={one.id === 'journeys' && count > 0 ? `${one.label} ${fullCount}` : undefined}
                aria-selected={tab === one.id}
                aria-controls={`overview-panel-${one.id}`}
                tabIndex={tab === one.id ? 0 : -1}
                className="ovpage__tab"
                onClick={() => openOverviewTab(one.id)}
              >
                {one.label}
                {one.id === 'journeys' && count > 0 && (
                  <span className="ovpage__tab-count">
                    <span className="ovpage__tab-count-words">{fullCount}</span>
                    <span className="ovpage__tab-count-short" aria-hidden="true">{total === null ? count : `${count}/${total}`}</span>
                  </span>
                )}
                {one.id === 'review' && review.total > 0 && <span className="ovpage__tab-count" title={questionWords(review.counts)}>{review.total}</span>}
              </button>
            ))}
          </div>
          <span className="ovpage__tabs-hint" aria-hidden="true">
            <ChevronRight size={14} />
          </span>
        </div>

        <div role="tabpanel" id={`overview-panel-${tab}`} aria-labelledby={`overview-tab-${tab}`} className="ovpage__panel">
          {tab === 'home' && <ArchitectureOverview review={review} members={members} openId={openId} openName={openName} model={model} />}
          {tab === 'home' && (
            <OverviewHome
              system={system}
              context={context}
              members={members}
              words={words}
              recorded={recorded}
              traced={traced}
              onOpen={go}
              onSeeJourneys={seeJourneys}
            />
          )}
          {tab === 'journeys' && <OverviewJourneys members={members} words={words} derived={traced} openPath={journeysPath} onOpen={go} />}
          {tab === 'diagrams' && <DiagramsTree system={system} members={members} onOpen={go} />}
          {tab === 'ownership' && <OverviewOwnership members={members} focusId={system.currentDiagramId} />}
          {tab === 'changes' && <ChangesPanel />}
          {tab === 'review' && <OverviewReview members={members} review={review} focusId={system.currentDiagramId} />}
        </div>
      </div>
      {writing && <OverviewEditor words={words} all={recordedJourneysOf(members)} onClose={() => setWriting(false)} />}
    </main>
  )
}

/** Lands the reader on a diagram, or on a block inside one, and puts the page away. The opening is
    the browser's own: one entry pushed, as a move of the reader's own is. */
function go(target: OverviewTarget): void {
  void useDiagrams.getState().open(target.diagramId, target.blockId === undefined ? undefined : { pick: target.blockId })
}

/** The first tab: the context around the system, the journeys that stand for it, and the way into
    what it is made of. Nothing folded — this is the answer, not a menu. */
function OverviewHome({
  system,
  context,
  members,
  words,
  recorded,
  traced,
  onOpen,
  onSeeJourneys,
}: {
  system: OverviewSystem
  context: SystemContext
  members: readonly StoredDiagram[]
  words: OverviewWords
  recorded: boolean
  traced: ReturnType<typeof derivedPathsOf>
  onOpen: (target: OverviewTarget) => void
  onSeeJourneys: () => void
}) {
  const deeper = context.unshown
  const root = members[0]
  const children = system.diagrams.slice(1)
  const containers = children.filter((row) => row.level === 'containers')
  const components = children.filter((row) => row.level === 'components' || (row.level === undefined && root?.model.level === undefined))
  const [unfolded, setUnfolded] = useState(false)
  const toggle = useRef<HTMLButtonElement>(null)

  return (
    <div className="overview overview--home">
      {context.participants.length > 1 ? (
        <section className="overview__section overview__context" aria-labelledby="overview-context-heading">
          <div className="overview__context-heading">
            <h3 className="overview__subheading" id="overview-context-heading">
              System context
              <span className="overview__context-from" title={context.authored ? 'C4 · level 1, as drawn' : 'C4 · derived from the diagrams, no level 1 drawn'}>
                {context.authored ? 'From the system context diagram' : 'Inferred from the other diagrams'}
              </span>
            </h3>
            <button ref={toggle} type="button" className="overview__unfold" aria-expanded={unfolded} onClick={() => setUnfolded(!unfolded)}>
              {unfolded ? 'Back to summary' : 'Show every participant'}
            </button>
          </div>
          {unfolded
            ? <OverviewContextMap context={context} systemName={system.name} onOpen={onOpen} />
            : <ContextCards context={context} onOpen={onOpen} expand={() => { toggle.current?.focus(); setUnfolded(true) }} />}
          {deeper.length > 0 && (
            <p className="overview__note">
              Also drawn deeper in, not on this map:{' '}
              {deeper.map((one) => (
                <span key={one.id}>
                  <button
                    type="button"
                    className="overview__choose"
                    onClick={() => {
                      if (one.target) onOpen(one.target)
                    }}
                  >
                    {one.name}
                  </button>{' '}
                </span>
              ))}
            </p>
          )}
        </section>
      ) : (
        <p className="overview__empty">
          {system.blocks === 0 ? 'Nothing is drawn yet. The blocks you add are counted here, and the context around them is drawn.' : 'No people, apps or outside systems are drawn yet.'}
        </p>
      )}

      <section className="overview__section overview__keyjourneys" aria-labelledby="overview-keyjourneys-heading">
        <h3 className="overview__subheading" id="overview-keyjourneys-heading">
          Key journeys
          <span className="overview__context-from">{recorded ? (words.chosen ? 'as chosen' : 'first of the recordings, in drawing order') : traced.length > 0 ? 'traced, none recorded' : 'none recorded'}</span>
        </h3>
        <OverviewKeyJourneys members={members} words={words} traced={traced} onSeeAll={onSeeJourneys} />
      </section>

      {(containers.length > 0 || components.length > 0 || children.length > 0) && (
        <section className="overview__section" aria-labelledby="overview-inside-heading">
          <h3 className="overview__subheading" id="overview-inside-heading">
            Inside the system
          </h3>
          <div className="overview__inside">
            {containers.map((row) => (
              <button key={row.id} type="button" className="overview__inside-link" onClick={() => onOpen({ diagramId: row.id })}>
                Containers <span className="overview__inside-name">{row.name}</span>
              </button>
            ))}
            {components.map((row) => (
              <button key={row.id} type="button" className="overview__inside-link" onClick={() => onOpen({ diagramId: row.id })}>
                Components <span className="overview__inside-name">{row.name}</span>
              </button>
            ))}
            {containers.length === 0 && components.length === 0 && children.length > 0 && (
              <button type="button" className="overview__inside-link" onClick={() => onOpen({ diagramId: children[0]!.id })}>
                The drawing beneath <span className="overview__inside-name">{children[0]!.name}</span>
              </button>
            )}
          </div>
        </section>
      )}
      <OverviewConcerns members={members} onOpen={onOpen} />
      {DependantSystems && root && <Suspense fallback={null}><DependantSystems rootId={root.id} /></Suspense>}
    </div>
  )
}

/** Every diagram of the system, from the whole to the parts, each opening with the browser's own history. */
function DiagramsTree({
  system,
  members,
  onOpen,
}: {
  system: OverviewSystem
  members: readonly StoredDiagram[]
  onOpen: (target: OverviewTarget) => void
}) {
  return (
    <ol className="overview__diagrams">
      {system.diagrams.map((row) => (
        <DiagramRow key={row.id} row={row} members={members} current={row.id === system.currentDiagramId} onOpen={onOpen} />
      ))}
    </ol>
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
  members: readonly StoredDiagram[]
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
          {current && <span className="overview__here">Last viewed</span>}
        </button>
        <span className="overview__counts">
          {`${row.blocks} block${row.blocks === 1 ? '' : 's'} inside${row.questions > 0 ? ` · ${row.questions} open question${row.questions === 1 ? '' : 's'}` : ''}`}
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
