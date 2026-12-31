import { ChevronDown, ChevronUp, FolderOpen, Plus } from 'lucide-react'
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { availableProviders, providerOf } from '../io/files/providers.ts'
import { linkTo } from '../io/share.ts'
import { copyText } from '../io/systemClipboard.ts'
import type { MyShare } from '../io/share.ts'
import { sharingOn } from '../io/share.ts'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import { bundledExamples, bundledExamplesIfReady, openExample } from '../state/examples.ts'
import type { Sample } from '../state/examples.ts'
import type { DiagramSummary } from '../io/storage.ts'
import { recentDiagrams, useDiagrams, useDiagramsKept } from '../state/diagrams.ts'
import { systemsOf } from '../io/systemMap.ts'
import { usePhoneWindow } from '../state/layout.ts'
import { useUi } from '../state/ui.ts'
import { useViewOnlyChrome } from '../state/editingLock.ts'
import { Dialog } from './Dialog.tsx'
import { MyLinks } from './MyLinks.tsx'
import { lazyPart } from './lazyPart.ts'
import { SampleList } from './SampleList.tsx'
import { focusLibraryPlace } from './focusLibraryPlace.ts'
import { DiagramRow } from './LibraryDiagramRow.tsx'
import { CMD } from './more.ts'
import { useWhereItLives } from './whereItLives.ts'

/*
 * The Library: the one list of every diagram, opened from the name on the bar. Starting and opening
 * live at the head — New, Open a file, Drive — and the sections follow: the discussions and the
 * versions that wait for this person; the diagrams kept on this device, most recently used first; My links
 * and Watching, moved here from Share; the examples. On a wide window the sheet shows two columns, the
 * device rows on the left and Workspace, My links and the examples on the right, so the examples are
 * found without scrolling; the order of the sections themselves does not move, so the keyboard order
 * stays the one narrow windows show.
 * Saving and exporting the open diagram are More's to offer, and marking one as checked is the
 * diagram's Properties: none of them are copied here.
 */

const WorkspaceDirectory = lazyPart(() => import('./WorkspaceDirectory.tsx').then((part) => ({ default: part.WorkspaceDirectory })))
const PortfolioSheet = lazyPart(() => import('./PortfolioSheet.tsx').then(part => ({ default: part.PortfolioSheet })))
const ProjectBrowser = lazyPart(() => import('./ProjectBrowser.tsx').then(part => ({ default: part.ProjectBrowser })))

const NeedsAttentionCount = lazy<(props: { onSummary: (summary: string) => void }) => React.ReactNode>(() => import('./NeedsAttention.tsx').then((part) => ({ default: part.NeedsAttentionCount }), () => ({ default: () => null })))

// Read directly, so a build with notices off drops the import. A part that cannot be fetched is left out of the Library.
const WaitingDiscussions = import.meta.env.VITE_DISCUSSION_NOTICES === '1' ? lazy<() => React.ReactNode>(() => import('./WaitingDiscussions.tsx').then((part) => ({ default: part.WaitingDiscussions }), () => ({ default: () => null }))) : null
// The build switch of the version reviews (onDemandSheets.ts). Fetched with the Library, not at startup.
const WaitingReviews = import.meta.env.VITE_VERSION_REVIEW === '1' ? lazyPart(() => import('./WaitingReviews.tsx').then((part) => ({ default: part.WaitingReviews }))) : null

/** The Library sheet. App draws it, as it draws the other sheets. */
export function Library() {
  const open = useUi((state) => state.library && !state.needsAttention)
  if (!open) return null
  return <LibrarySheet />
}

/** A sheet opened from the Library and closed again leaves the focus on nothing. It then goes back to the button on the bar. */
const openerOf = (focused: HTMLElement | null): HTMLElement | null =>
  focused === null || focused === document.body ? document.querySelector<HTMLElement>('.topbar__home, button.topbar__diagram') : focused

function LibrarySheet() {
  const close = () => useUi.getState().setLibrary(false)
  const [summary, setSummary] = useState('')
  const [portfolio, setPortfolio] = useState(false)
  const direct = useUi(state => state.allSystems)
  const reading = useUi(state => state.discussionThread !== null)
  const [browse, setBrowse] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const linkedFile = useDiagrams((state) => state.file)
  const providers = availableProviders()
  const hasLocal = providers.some((provider) => provider.id === 'local')
  const remoteProviders = providers.filter((provider) => provider.id !== 'local')
  const { create, importFile, openRemote } = useDiagrams.getState()
  const teamLinksOn = sharingOn() && firebaseAuth().available
  // The examples, once the bundled packs have been read: read already, drawn at once; still being read, drawn by the
  // effect below the moment they arrive.
  const [samples, setSamples] = useState<Sample[] | null>(() => bundledExamplesIfReady() ?? null)
  useEffect(() => {
    void bundledExamples().then(setSamples)
  }, [])

  // Only as the Library opens: coming back from one of its other sheets leaves the focus to that sheet.
  useEffect(() => {
    const { libraryAt } = useUi.getState()
    if (libraryAt !== null) return focusLibraryPlace(libraryAt)
  }, [])

  // The directory and Watching both show what is watched. Each reads it again after the other changes it.
  const [watchingChanges, setWatchingChanges] = useState(0)
  const onWatchingChanged = () => setWatchingChanges((count) => count + 1)

  // Every action here is the last thing the sheet does.
  const then = (action: () => void | Promise<unknown>) => {
    void action()
    close()
  }

  if (portfolio || direct) {
    const back = () => {
      if (direct) return close()
      setPortfolio(false)
      requestAnimationFrame(() => document.getElementById('library-portfolio')?.focus())
    }
    return (
      <div hidden={reading} inert={reading}>
        <Suspense fallback={<Dialog title="All systems" onClose={back}>Loading…</Dialog>}>
          <PortfolioSheet onClose={back} renderUnavailable={notice => <Dialog title="All systems" onClose={back}>{notice}</Dialog>} />
        </Suspense>
      </div>
    )
  }
  if (reading) return null
  if (browse) {
    return (
      <Dialog title="Local project" wide onClose={close} opener={openerOf}>
        <Suspense fallback={<p role="status">Opening project browser…</p>}>
          <ProjectBrowser />
        </Suspense>
      </Dialog>
    )
  }

  return (
    <Dialog title="Library" wide onClose={close} opener={openerOf}>
      <div className="library">
        <div className="library__head">
          <NewActions create={create} />
          <div className="library__opens">
            <button type="button" className="library__action button" onClick={() => (hasLocal ? then(() => openRemote('local')) : fileInput.current?.click())}>
              <FolderOpen size={14} aria-hidden="true" />
              Open a file…
            </button>
            <button type="button" className="library__action button" onClick={() => setBrowse(true)}>
              <FolderOpen size={14} aria-hidden="true" />
              Browse a project…
            </button>
            {remoteProviders.map((provider) => (
              <button type="button" className="library__action button" key={provider.id} onClick={() => then(() => openRemote(provider.id))}>
                <FolderOpen size={14} aria-hidden="true" />
                Open from {provider.label}…
              </button>
            ))}
          </div>
        </div>

        <div className="library__columns">
          <div className="library__main">
            {WaitingDiscussions && <Suspense fallback={null}><WaitingDiscussions /></Suspense>}
            {teamLinksOn && WaitingReviews && <Suspense fallback={null}><WaitingReviews /></Suspense>}

            {summary && <p role="status" className="dialog__text">{summary}</p>}
            <div className="library__opens">
              <button id="library-portfolio" type="button" className="library__action button" onClick={() => setPortfolio(true)}>System portfolio</button>
              <button id="library-needs-attention" type="button" className="library__action button" onClick={() => useUi.getState().setNeedsAttention(true)}>
                Needs attention<Suspense fallback={null}><NeedsAttentionCount onSummary={setSummary} /></Suspense>
              </button>
            </div>

            <OnThisDevice onDone={close} />
          </div>

          <div className="library__side">
            {teamLinksOn && (
              <section className="library__section">
                <h3 className="help__heading">Workspace</h3>
                <Suspense fallback={<p role="status">Loading directory…</p>}>
                  <WorkspaceDirectory watchingChanges={watchingChanges} onWatchingChanged={onWatchingChanged} />
                </Suspense>
              </section>
            )}

            {teamLinksOn && (
              <section className="library__section">
                <h3 className="help__heading" id="library-my-links" tabIndex={-1}>My links</h3>
                <MyLinks
                  watchingChanges={watchingChanges}
                  onWatchingChanged={onWatchingChanged}
                  onOpen={(one: MyShare) => {
                    // A team link opens by its id, so its link can be copied from a row. An anonymous one
                    // opens by its key, which only the browser that made it has: its settings stand in.
                    if (one.mode === 'team') void copyText(linkTo(window.location.href, { id: one.id, key: null }))
                    else useUi.getState().setLinkSettings({ id: one.id, mode: one.mode, title: one.title || one.id, expiresAt: one.expiresAt })
                  }}
                />
              </section>
            )}

            {samples && samples.length > 0 && (
              <section className="library__section">
                <h3 className="help__heading">Examples</h3>
                <SampleList
                  samples={samples}
                  onOpen={(sample) => {
                    void openExample(sample)
                    close()
                  }}
                />
              </section>
            )}

            {!teamLinksOn && (
              <section className="library__section">
                <h3 className="help__heading">Workspace</h3>
                <p className="share__note">Team links are not set up on this site, so there is no Workspace directory.</p>
              </section>
            )}
          </div>
        </div>

        <p className="popover__foot">
          {linkedFile
            ? `${CMD}+S saves to "${linkedFile.name}" on ${providerOf(linkedFile.provider)?.label ?? linkedFile.provider}.`
            : 'A diagram file dropped anywhere on the page opens as a new diagram.'}
        </p>
        <input
          id="diagram-file"
          ref={fileInput}
          type="file"
          accept=".json,application/json"
          className="visually-hidden"
          aria-hidden="true"
          tabIndex={-1}
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) then(() => importFile(file))
            event.target.value = ''
          }}
        />
      </div>
    </Dialog>
  )
}

/** Starting a diagram: New, with the same packs to be had under its small arrow. */
function NewActions({ create }: { create: (name?: string, samePacks?: boolean) => Promise<void> }) {
  const [moreAsked, setMoreAsked] = useState(false)
  const close = () => useUi.getState().setLibrary(false)
  const then = (action: () => void | Promise<unknown>) => {
    void action()
    close()
  }

  return (
    <div className="library__new">
      <button type="button" className="library__action button button--primary" onClick={() => then(() => create())}>
        <Plus size={14} aria-hidden="true" />
        New
      </button>
      <button
        type="button"
        className="library__action button library__arrow"
        title="New with the same packs"
        aria-label="New with the same packs"
        aria-expanded={moreAsked}
        onClick={() => setMoreAsked((asked) => !asked)}
      >
        {moreAsked ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
      </button>
      {moreAsked && (
        <button type="button" className="library__action library__same-packs" onClick={() => then(() => create(undefined, true))}>
          New with the same packs
        </button>
      )}
    </div>
  )
}

/** The diagrams kept in this browser: the open one first, then the recent order, then the rest. */
function OnThisDevice({ onDone }: { onDone: () => void }) {
  const [search, setSearch] = useState('')
  const listing = useDiagrams((state) => state.listing)
  const openId = useDiagrams((state) => state.id)
  const viewOnly = useViewOnlyChrome()
  const { said } = useWhereItLives()
  const phone = usePhoneWindow()

  const diagrams = useDiagramsKept()
  const contextOf = useMemo(() => {
    // Only children need a system label. If a child belongs to two systems, show the first.
    const context = new Map<string, string>()
    for (const group of systemsOf(diagrams)) {
      for (const member of group.members) {
        if (member.id !== group.top.id && !context.has(member.id)) context.set(member.id, group.top.name)
      }
    }
    return context
  }, [diagrams])

  const recent = recentDiagrams()
  const rank = (id: string) => {
    if (id === openId) return -1
    const at = recent.indexOf(id)
    return at === -1 ? Number.MAX_SAFE_INTEGER : at
  }
  const rows = [...listing].sort((one, other) => rank(one.id) - rank(other.id) || other.savedAt - one.savedAt)

  // A child of a kept parent hangs under it, the recent order kept within a family; one whose parent
  // is not kept here stands at the top, with only its words to say where it belongs. The set-in is
  // the map tree's, so the two lists read alike.
  const byId = new Map(diagrams.map((diagram) => [diagram.id, diagram]))
  const childrenOf = new Map<string, DiagramSummary[]>()
  const tops: DiagramSummary[] = []
  for (const row of rows) {
    const parentId = byId.get(row.id)?.parent?.diagramId ?? null
    if (parentId !== null && byId.has(parentId)) {
      const family = childrenOf.get(parentId)
      if (family === undefined) childrenOf.set(parentId, [row])
      else family.push(row)
    } else tops.push(row)
  }
  const placed: { row: DiagramSummary; depth: number }[] = []
  const hang = (row: DiagramSummary, depth: number) => {
    placed.push({ row, depth })
    for (const child of childrenOf.get(row.id) ?? []) hang(child, depth + 1)
  }
  for (const top of tops) hang(top, 0)
  // A kept tree has no circle, the checker refusing one, but a listing come round anyway is still
  // shown: what the walk above did not reach stands at the top, in the order it was listed in.
  const seen = new Set(placed.map(({ row }) => row.id))
  for (const row of rows) if (!seen.has(row.id)) placed.push({ row, depth: 0 })

  const term = search.trim().toLowerCase()
  const visible = term ? placed.filter(({ row }) =>
    row.name.toLowerCase().includes(term) || contextOf.get(row.id)?.toLowerCase().includes(term)) : placed

  return (
    <section className="library__section">
      <h3 className="help__heading">On this device</h3>
      {rows.length > 0 && (
        <input id="library-search" type="search" className="text-input" aria-label="Search diagrams on this device"
          placeholder="Search diagrams or systems" value={search}
          onChange={event => setSearch(event.target.value)}
          onKeyDown={event => {
            if (event.key === 'Escape' && search) {
              event.preventDefault()
              event.stopPropagation()
              setSearch('')
            }
          }} />
      )}
      {term && <p role="status" className="share__note">{visible.length
        ? visible.length + (visible.length === 1 ? ' diagram found' : ' diagrams found')
        : 'No diagrams found on this device.'}</p>}
      {(phone || viewOnly) && <p className="library__where">{said.words}</p>}
      {phone && (
        <>
          <button type="button" className="library__action button" onClick={() => {
            useDiagrams.getState().saveAs()
            onDone()
          }}>
            Back up this diagram
          </button>
          <p className="share__note">
            To remove a local copy, tap … beside its name and choose Delete.
            {sharingOn() && ' To share, open More on the diagram.'}
          </p>
        </>
      )}
      {rows.length === 0 ? (
        <p className="share__note">No diagrams kept here yet. New, or an example below, begins one.</p>
      ) : (
        <ul className="library__diagrams">
          {visible.map(({ row, depth }) => (
            <DiagramRow key={row.id} row={row} current={row.id === openId} context={contextOf.get(row.id)} depth={term ? 0 : depth} onDone={onDone} />
          ))}
        </ul>
      )}
    </section>
  )
}
