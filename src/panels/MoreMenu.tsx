import { ArrowLeft, Ellipsis } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useReactFlow } from '@xyflow/react'
import { openSample } from '../canvas/focus.ts'
import { challengeSample } from '../challenges/open.ts'
import { providerOf } from '../io/files/providers.ts'
import { loadSaved } from '../io/storage.ts'
import type { StoredDiagram } from '../io/storage.ts'
import { listWatching, sharingOn } from '../io/share.ts'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import type { Model } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import { packRegistry } from '../packs/registry.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { bundledExamples } from '../state/examples.ts'
import type { Sample } from '../state/examples.ts'
import { downloadReviewStats, reviewStatsOf } from '../state/reviewStats.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import type { MorePage } from '../state/ui.ts'
import { HelpSheet } from './HelpSheet.tsx'
import { ChallengeList } from './ChallengeList.tsx'
import { Popover } from './Popover.tsx'
import { SampleList } from './SampleList.tsx'
import { carryOut, moreItems, unseenCount } from './more.ts'
import { usePopover } from './popover.ts'

/** What each page is called for someone who cannot see it. The rows are the sheet itself; the others are what they hold. */
const PAGE_NAMES = { main: 'More', examples: 'Examples', challenges: 'Challenges', shortcuts: 'Keyboard shortcuts', stats: 'Review stats' } satisfies Record<MorePage, string>

/**
 * The sheet under the top bar's More button: everything that was taken off the bar so that the bar stays quiet.
 * It has four pages: the rows, the examples, the challenges, and the shortcuts, which the ? key opens as well.
 */
export function MoreMenu() {
  const page = useUi((state) => state.morePage)
  const flow = useReactFlow()
  const setPage = useUi((state) => state.setMorePage)
  const cleared = useUi((state) => state.cleared)
  const open = page !== null
  const popover = usePopover(useMemo(() => ({ open, setOpen: (on: boolean) => setPage(on ? 'main' : null) }), [open, setPage]))
  const [samples, setSamples] = useState<Sample[] | null>(null)

  // The examples are read from the packs the first time the page is opened.
  useEffect(() => {
    if (page !== 'examples') return
    void bundledExamples().then(setSamples)
  }, [page])

  return (
    <Popover popover={popover} label="More" sheetName={page ? PAGE_NAMES[page] : 'More'} icon={<Ellipsis size={16} />} wide={page !== 'main'}>
      {page === 'main' && <MoreRows />}
      {page === 'examples' && (
        <>
          <button type="button" className="more__back" onClick={() => setPage('main')}>
            <ArrowLeft size={14} aria-hidden="true" />
            Back to more
          </button>
          <h2 className="popover__title">Examples</h2>
          <p className="popover__text">
            Something to look through and play with. Each opens as a new diagram beside the ones kept here, and in place of an empty, unnamed one.
          </p>
          {!samples && <p className="popover__text">Loading examples…</p>}
          {/* Opening one is the last thing the sheet does. */}
          {samples && (
            <SampleList
              samples={samples}
              onOpen={(sample) => {
                openSample(sample, flow)
                setPage(null)
              }}
            />
          )}
        </>
      )}
      {page === 'challenges' && (
        <>
          <button type="button" className="more__back" onClick={() => setPage('main')}>
            <ArrowLeft size={14} aria-hidden="true" />
            Back to more
          </button>
          <h2 className="popover__title">Challenges</h2>
          <p className="popover__text">Fix a small system until every goal is met, then read why it matters.</p>
          {/* Opening one is the last thing the sheet does. */}
          <ChallengeList
            cleared={cleared}
            onOpen={(challenge) => {
              openSample(challengeSample(challenge), flow)
              setPage(null)
            }}
          />
        </>
      )}
      {page === 'shortcuts' && <HelpSheet />}
      {page === 'stats' && (
        <>
          <button type="button" className="more__back" onClick={() => setPage('main')}>
            <ArrowLeft size={14} aria-hidden="true" />
            Back to more
          </button>
          <h2 className="popover__title">Review stats</h2>
          <p className="popover__text">
            What the review asked of every diagram kept in this browser, and what became of it: put aside, or settled by a change. The counts are
            made here and sent nowhere; the file is yours to send by hand.
          </p>
          <ReviewStatsTable diagrams={loadSaved().saved?.diagrams ?? []} packsOf={packsOf} />
          <button type="button" className="button" onClick={() => downloadReviewStats(loadSaved().saved?.diagrams ?? [], packsOf)}>
            Download the counts as a JSON file
          </button>
        </>
      )}
    </Popover>
  )
}

/** How each diagram kept here is asked its questions: with the packs it runs with. */
const packsOf = (model: Model) => packRegistry.activeFor(model.packs).packs

/** The counts, one row per diagram kept here, and all of them together. */
export function ReviewStatsTable({ diagrams, packsOf }: { diagrams: readonly StoredDiagram[]; packsOf: (model: Model) => readonly PackManifest[] }) {
  const said = reviewStatsOf(diagrams, packsOf)
  return (
    <table className="stats">
      <thead>
        <tr>
          <th scope="col">Diagram</th>
          <th scope="col">Asked</th>
          <th scope="col">Put aside</th>
          <th scope="col">Resolved by a change</th>
        </tr>
      </thead>
      <tbody>
        {said.diagrams.map((row) => (
          <tr key={row.id}>
            <td>{row.name}</td>
            <td>{row.raised}</td>
            <td>{row.putAside}</td>
            <td>{row.resolved}</td>
          </tr>
        ))}
        <tr className="stats__totals">
          <td>In all</td>
          <td>{said.totals.raised}</td>
          <td>{said.totals.putAside}</td>
          <td>{said.totals.resolved}</td>
        </tr>
      </tbody>
    </table>
  )
}

/** The rows of the sheet, worked out from what is on screen. */
function MoreRows() {
  const hasLayers = useDiagram((state) => (state.model.layers?.length ?? 0) > 0)
  const linkedFile = useDiagrams((state) => state.file)
  const file = linkedFile ? { name: linkedFile.name, label: providerOf(linkedFile.provider)?.label ?? linkedFile.provider } : null
  // How many watched links have something unseen, so the row that opens My links says why to open it. Asked once
  // while the sheet stands open, where someone is signed in; a list that says nothing leaves the row quiet.
  const [unseen, setUnseen] = useState(0)
  useEffect(() => {
    let live = true
    void (async () => {
      if (!firebaseAuth().available || firebaseAuth().current() === null) return
      const token = await firebaseAuth().idToken()
      if (!token || !live) return
      const watched = await listWatching(token)
      if (live && watched.ok) setUnseen(unseenCount(watched.value))
    })()
    return () => {
      live = false
    }
  }, [])
  const sections = moreItems({
    hasLayers,
    layersShown: useUi((state) => state.layersShown),
    paletteOpen: useUi((state) => state.paletteOpen),
    panelOpen: useUi((state) => state.panelOpen),
    theme: useUi((state) => state.theme),
    miniMapShown: useUi((state) => state.miniMapShown),
    canShare: sharingOn(),
    file,
    unseen,
  })
  // The advanced rows start put away, and stay as they are while the sheet is open.
  const [advancedOpen, setAdvancedOpen] = useState(false)

  return (
    <>
      <h2 className="popover__title">More</h2>
      {sections.map((section) =>
        section.advanced ? (
          <section key={section.title ?? 'actions'} aria-label={section.title}>
            <button
              type="button"
              className="more__advanced"
              aria-expanded={advancedOpen}
              onClick={() => setAdvancedOpen((open) => !open)}
            >
              {section.title}
            </button>
            {advancedOpen && (
              <ul className="more" aria-label={section.title}>
                {section.items.map((item) => (
                  <li key={item.action}>
                    <button type="button" className="more__row" onClick={() => carryOut(item.action)}>
                      <span className="more__text">
                        <span className="menu__label">{item.label}</span>
                        {item.hint && <span className="menu__hint">{item.hint}</span>}
                      </span>
                      {item.shortcut && <Keys shortcut={item.shortcut} />}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : (
          <section key={section.title ?? 'actions'} aria-label={section.title}>
            {section.title && <h3 className="help__heading">{section.title}</h3>}
            <ul className={section.choices ? 'menu' : 'more'} role={section.choices ? 'radiogroup' : undefined} aria-label={section.title}>
              {section.items.map((item) => (
                <li key={item.action}>
                  <button
                    type="button"
                    role={section.choices ? 'radio' : undefined}
                    aria-checked={section.choices ? item.chosen === true : undefined}
                    className={section.choices ? `menu__option${item.chosen ? ' is-chosen' : ''}` : 'more__row'}
                    onClick={() => carryOut(item.action)}
                  >
                    <span className="more__text">
                      <span className="menu__label">
                        {item.label}
                        {item.count !== undefined && item.count > 0 && (
                          <span className="share__badge share__badge--team">{item.count}</span>
                        )}
                      </span>
                      {item.hint && <span className="menu__hint">{item.hint}</span>}
                    </span>
                    {item.shortcut && <Keys shortcut={item.shortcut} />}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ),
      )}
    </>
  )
}

/** The keys of one shortcut, as chips: "Ctrl/Cmd+S" is two chips with the sign between them. */
function Keys({ shortcut }: { shortcut: string }) {
  return (
    <span className="more__keys">
      {shortcut.split('+').map((key, index) => (
        <span key={key}>
          {index > 0 && '+'}
          <kbd>{key}</kbd>
        </span>
      ))}
    </span>
  )
}
