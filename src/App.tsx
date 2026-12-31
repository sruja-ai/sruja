import type { EditorDraft } from './mcp/draftView.ts'
import { ReactFlowProvider } from '@xyflow/react'
import { Suspense, useEffect, useState } from 'react'
import { SkipNavigation } from './panels/ReviewNavigation.tsx'
import { Canvas } from './canvas/Canvas.tsx'
import { useShortcuts } from './canvas/keyboard.ts'
import { reportAppError } from './io/errorReport.ts'
import { exampleLinkIn } from './io/exampleLink.ts'
import { sharedLinkIn } from './io/share.ts'
import { localLinkIn } from './io/localLink/asked.ts'
import { firstVisit, followPageLinks, restore, welcome } from './io/startup.ts'
import type { SlackFinishOutcome } from './io/linkSlack.ts'
import type { TeamsFinishOutcome } from './io/linkTeams.ts'
import { SaveChangedError } from './io/startupStorage.ts'
import { requireStartupStyles } from './io/startupStyles.ts'
import { pageStorage, pendingMigrationReport } from './io/storage.ts'
import { bootInfo } from './i18n/boot.ts'
import { stripLang } from './i18n/locales.ts'
import { useLocale } from './i18n/localeStore.ts'
import { useT } from './i18n/useT.ts'
import { MigrationReportSheet } from './panels/MigrationReport.tsx'
import { OnDemandSheets } from './panels/OnDemandSheets.tsx'
import { lazyPart } from './panels/lazyPart.ts'
import { MoveDialog } from './panels/MoveDialog.tsx'
import { offerRefusedVersion } from './state/refusedVersion.ts'
import { StaleTabDialog } from './panels/StaleTabDialog.tsx'
const SlackFinishNotice = lazyPart(() => import('./panels/SlackFinishNotice.tsx').then((part) => ({ default: part.SlackFinishNotice })))
const TeamsFinishNotice = lazyPart(() => import('./panels/TeamsFinishNotice.tsx').then((part) => ({ default: part.TeamsFinishNotice })))
import { DetailDialog } from './panels/DetailDialog.tsx'
// The overview is the one page-sized part of the shell, and it is not needed until it is asked
// for: it loads when the reader first opens it, so the drawing's first paint carries none of it.
const DrawingChat = import.meta.env.MODE === 'standalone' ? null : lazyPart(() => import('./draw/DrawingChat.tsx').then(part => ({ default: part.DrawingChat })))
const AgentLinkBar = lazyPart(() => import('./panels/AgentLinkBar.tsx').then((part) => ({ default: part.AgentLinkBar })))
const SystemOverview = lazyPart(() => import('./panels/SystemOverview.tsx').then((part) => ({ default: part.SystemOverview })))
import { TidySheet } from './panels/TidySheet.tsx'
import { Inspector } from './panels/Inspector.tsx'
import { Library } from './panels/Library.tsx'
import { DriveSaveDialog } from './panels/DriveSaveDialog.tsx'
import { SearchDialog } from './panels/SearchDialog.tsx'
import { BrowserReviewAsk } from './panels/BrowserReviewAsk.tsx'
import { DiagramNavigation } from './panels/DiagramSidebar.tsx'
import { PresentBar } from './panels/PresentBar.tsx'
import { AppFoot } from './panels/AppFoot.tsx'
import { WalkthroughBar } from './panels/WalkthroughBar.tsx'
import { TourBar } from './panels/TourBar.tsx'
import { offerTourIfNew } from './state/tour.ts'
import { StartupFailed } from './panels/StartupFailed.tsx'
import { RecoveryCopyDialog } from './panels/RecoveryCopyDialog.tsx'
import { Toasts } from './panels/Toasts.tsx'
import { Toolbar } from './panels/Toolbar.tsx'
import { useDocumentTitle } from './panels/documentTitle.ts'
import { useDiagrams } from './state/diagrams.ts'
import { noRoomForPanels, useNoRoomForPanels } from './state/layout.ts'
import { dismissPresentation, presentFromLink } from './state/playback.ts'
import { useSaving } from './state/saving.ts'
import { observeOpenDiagram } from './state/reviewStats.ts'
// On a line of its own, from the same sheet as the line it belongs beside: a branch that adds under that line, as one does
// that opens an example from a link, then merges without a conflict.
import { usePhoneWindow } from './state/layout.ts'
import { prefsOf } from './state/prefs.ts'
import { startupPrefs } from './state/startupPrefs.ts'
import { useDiagram } from './state/store.ts'
import { resolvedTheme, systemPrefersDark } from './state/theme.ts'
import { useUi } from './state/ui.ts'
import type { Theme } from './state/ui.ts'
import { throwOnSmokeEdit } from './testing/smokeCrash.ts'
import { DialogProbe } from './testing/DialogProbe.tsx'
import { useShallow } from 'zustand/react/shallow'
import './styles/tokens.css'
import './styles/base.css'
import './styles/app-bar.css'
import './styles/app-panels.css'
import './styles/app-overlays.css'
import './panels/inspector.css'
import './panels/decision-binding.css'
import './panels/flows.css'
import './panels/sheets.css'
import './panels/map.css'
import './panels/overview.css'
import './panels/responsibilities.css'

// Read once, so React's development double-invocation of effects cannot restore twice.
let startup: ReturnType<typeof restore> | undefined
// Whether this page was reached by following a link to a shared diagram, read once for the same reason.
const following = sharedLinkIn(window.location.hash) !== null
// Whether it was reached by a link to an example (`?example=<id>`), read once for the same reason.
const requestedExample = exampleLinkIn(window.location.search)
// The address the page arrived at, read once: the landing that follows writes the address of where
// it actually stood, and the local route in the address has to be read before that can happen.
const incomingSearch = new URLSearchParams(window.location.search).getAll('mcp').includes('1') ? '' : window.location.search
// Whether the local link's command served this page, and the one-time code its address carries. Null on every other page.
const localLink = localLinkIn({ hash: window.location.hash }, document)

export function App({ draft }: { draft?: EditorDraft } = {}) {
  const [ready, setReady] = useState(false)
  // Why the page could not finish starting, if it could not. It then never becomes ready, so nothing is saved over what is kept.
  const [startFailure, setStartFailure] = useState<'not loaded' | 'saves kept changing' | null>(null)
  // Whether a talk is to start as soon as the diagram a link opened is on screen.
  const [talkOfLink, setTalkOfLink] = useState(false)
  // What came of finishing a Slack connect from the window Slack sent back, if this page arrived with one.
  const [slackFinish, setSlackFinish] = useState<SlackFinishOutcome | null>(null)
  const [teamsFinish, setTeamsFinish] = useState<TeamsFinishOutcome | null>(null)
  const t = useT()
  const model = useDiagram((state) => state.model)
  const viewport = useDiagrams((state) => state.viewport)
  const openId = useDiagrams((state) => state.id)
  const theme = useUi((state) => state.theme)
  const locale = useLocale((state) => state.locale)
  // While presenting, only the canvas and the caption bar are on show.
  const presenting = useUi((state) => state.presenting !== null)
  const drawingChat = useUi(state => state.drawingChat)
  const overview = useUi((state) => state.overview)
  const describing = useUi((state) => state.describing)
  const importing = useUi((state) => state.importing)
  const deleting = useUi((state) => state.deleting)
  // A selector must return the same value until the state really changes, so several settings are selected through a
  // comparison of their values: what is kept of the interface between visits changes only when one of them does.
  const prefs = useUi(useShallow(prefsOf))
  const noRoom = useNoRoomForPanels()
  const phone = usePhoneWindow()
  const driveSaving = useUi((state) => state.driveSaving)

  // A panel the person has not shown or hidden by hand follows the window: put away where there is no room for both.
  useEffect(() => useUi.getState().followWindow(noRoom), [noRoom])
  // Below 600 wide the diagram is only looked at, until the person asks to draw in it: the mode follows the window until it is
  // switched by hand (the panel state).
  useEffect(() => useUi.getState().followPhone(phone), [phone])
  // The review's counts (More, under Advanced) are read from the diagram's every change, so they are there
  // whether or not the page is ever opened.
  useEffect(observeOpenDiagram, [])
  // The browser's Back and Forward walk the diagrams the person has been in (spec 19, N.2b).
  useEffect(() => {
    if (!ready) return
    const onPop = (event: PopStateEvent) => {
      const restoreFocus = dismissPresentation()
      const focusBack = () => restoreFocus?.()
      void useDiagrams
        .getState()
        .historyPop(event.state)
        .then(focusBack, focusBack)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [ready])

  useEffect(() => {
    let live = true
    const start = async () => {
      startup ??= requireStartupStyles().then(() => restore())
      const result = await startup
      if (!live) return
      // The window as it is now, and not as it was when this page first drew. The saved diagrams can take a moment to
      // come in, and the person may have made the window narrower or wider meanwhile. This effect runs once, so the
      // width it was given at first draw is not the one to go by.
      // The kept preferences come back, with the language the boot resolved applied last: an explicit ?lang= outranks
      // a saved locale and a saved one stands when no query asks, whichever way each was kept.
      const { locale, ...kept } = startupPrefs(result.prefs, noRoomForPanels())
      useUi.setState(kept)
      useLocale.setState({ locale })
      const { prefs: _preferences, unavailableDiagramIds, ...open } = result
      useDiagrams.getState().adopt(open)
      const boot = bootInfo()
      // A one-time ?lang= request leaves the address with the other query parameters and the hash kept; the
      // language itself is kept by the ordinary save of preferences, together with whatever else was kept.
      // Everything after this reads the stripped search.
      const addressSearch = boot.fromQuery ? stripLang(incomingSearch) : incomingSearch
      if (boot.fromQuery) {
        history.replaceState(history.state, '', location.pathname + stripLang(window.location.search) + window.location.hash)
      }
      const first = firstVisit()
      // A link that was followed is opened before anything is shown: its diagram is what the person came for. Once it has
      // opened, it is taken out of the address, so that a reload does not open another copy of it.
      const followed = await followPageLinks({ hash: window.location.hash, search: addressSearch }, (search, keepHash) => history.replaceState(history.state, '', location.pathname + search + (keepHash ? location.hash : '')), unavailableDiagramIds)
      // A page the local link served opens the one file its command was started with, before anything is shown. The code
      // that pairs and saves loads only there, so the hosted site carries none of it.
      const openedLinked = localLink === null ? false : await (await import('./state/localLinkMode.ts')).openLinkedFile(localLink.code)
      if (draft && !await useDiagrams.getState().importModel(draft.model, draft.title)) throw new Error('Unable to open draft')
      if (draft?.view) useUi.setState(draft.view)
      const drawing = DrawingChat && addressSearch === '?draw=1' && !window.location.hash && !draft && !openedLinked && !followed.opened
      if (drawing) {
        history.replaceState(history.state, '', location.pathname)
        useUi.setState({ drawingChat: 'visible', overview: false })
      }
      useUi.getState().setTips(await welcome(first, followed.opened || openedLinked || !!draft || !!drawing))
      // A system opened from a link for the first time offers a tour of what is beneath it.
      if (followed.opened) offerTourIfNew()
      offerRefusedVersion()
      setTalkOfLink(followed.talk)
      if (followed.slack) setSlackFinish(followed.slack)
      if (followed.teams) setTeamsFinish(followed.teams)
      setReady(true)
    }
    start().catch((error: unknown) => {
      console.error('The page could not finish starting.', error)
      reportAppError('startup-stopped', error)
      if (live) setStartFailure(error instanceof SaveChangedError ? 'saves kept changing' : 'not loaded')
    })
    return () => {
      live = false
    }
  }, [draft])

  // The report a migration left to be shown once, read after the startup and the links have settled,
  // and held back while a talk is on show or a sheet has the focus (the change, phase 5B) — read when neither is.
  useEffect(() => {
    if (!ready || presenting || describing || importing || deleting !== null) return
    useUi.getState().setMigrationReport(pendingMigrationReport(pageStorage()))
  }, [ready, presenting, describing, importing, deleting])

  // A talk a link asked for starts once the canvas is on screen to show it.
  useEffect(() => {
    if (ready && talkOfLink) presentFromLink()
  }, [ready, talkOfLink])

  // Leave starter actions unobstructed until a person explicitly asks for a panel.
  // The panel follows the selection only beside the canvas. Over it, clearing a selection must not close the panel in use.
  const picked = useUi(state => state.selected.nodes.length + state.selected.edges.length > 0) && !noRoom
  const blank = model.nodes.length === 0 && !model.challenge
  useEffect(() => {
    // Opening properties by touch clears the saved preference. Only a layout or content
    // transition should apply the default again, or it closes the panel just opened.
    const ui = useUi.getState()
    const inspecting = noRoom && ui.selected.nodes.length + ui.selected.edges.length > 0
    if (ready && !ui.panelsChosen.panel && !inspecting) {
      useUi.setState({ panelOpen: !blank && !noRoom && (ui.reviewMarks || picked || Boolean(model.challenge)) })
    }
  }, [blank, noRoom, ready, model.challenge, picked])

  useTheme(theme)
  useEffect(() => {
    if (typeof document !== 'undefined' && document.documentElement) document.documentElement.lang = locale
  }, [locale])
  useSaving(ready, model, viewport, prefs)
  useDocumentTitle(ready, overview && !presenting)
  const fileOver = useFileDrop(ready)
  if (import.meta.env.VITE_SMOKE_CRASH === '1') throwOnSmokeEdit(model.nodes.length)
  const dialogProbe = import.meta.env.VITE_SMOKE_DIALOG === '1'

  if (startFailure) return <StartupFailed savesKeptChanging={startFailure === 'saves kept changing'} />

  if (!ready) {
    return (
      <div className="app app--loading">
        <div className="app__loading">{following ? t('startup.loading.shared') : requestedExample ? t('startup.loading.example') : localLink ? t('startup.loading.file') : t('startup.loading.restore')}</div>
        <Toasts />
      </div>
    )
  }

  return (
    <ReactFlowProvider>
      <div className={presenting ? 'app app--presenting' : 'app'}>
        {/* The heading of the page, for a screen reader: everything else on it is a part of the one app. It is its own, since
            the wordmark leaves the bar in a narrow window and the bar is put away while a talk is on. */}
        <h1 className="visually-hidden">Sruja</h1>
        {!presenting && !overview && <SkipNavigation />}
        {!presenting && <Toolbar />}
        {overview && !presenting ? (
          // The whole page below the bar becomes the system overview: the drawing waits, exactly as
          // it was, until the reader asks for it back. The page loads on this first ask. While a
          // talk is on, the page is put away instead (the bar above goes with it); the overview
          // state itself stands, but the page component remounts when the talk ends, so anything
          // held only in its local state — a draft being typed there, say — is lost across a talk.
          <div className="app__body app__body--overview">
          <DiagramNavigation />
          <Suspense
            fallback={
              <div className="ovpage-loading">
                <div className="ovpage__scroll">
                  <p className="overview__empty">Opening the overview…</p>
                </div>
              </div>
            }
          >
            <SystemOverview tour={<TourBar />} />
          </Suspense>
          </div>
        ) : (
          <>
        <div className="app__body">
          {/* The walkthrough of a first review says itself when it is on show: offered on a first visit, running when chosen, and never in a talk. */}
          <WalkthroughBar />
        {!presenting && <TourBar />}
          {!presenting && <DiagramNavigation />}
          <main className="app__canvas" tabIndex={-1} aria-label="The drawing">
            {/* Started afresh for each diagram, so each one gets its own saved view, or a fit when it has none. */}
            <Canvas key={openId} viewport={viewport} onViewportChange={(next) => useDiagrams.getState().setViewport(next)} />
          </main>
          {!presenting && <Inspector />}
        </div>
          </>
        )}
        {/* In the shell's footer track, so the canvas body and the overview always shrink above it. */}
        <AppFoot />
        {DrawingChat && drawingChat !== 'closed' && <Suspense fallback={null}>
          <DrawingChat key={openId} visible={drawingChat === 'visible' && !overview && !presenting} />
        </Suspense>}
        {localLink && !presenting && <Suspense fallback={null}><AgentLinkBar /></Suspense>}
        {presenting && <PresentBar />}
        <Shortcuts />
        {dialogProbe && <DialogProbe />}
        {!presenting && <MigrationReportSheet />}
        <MoveDialog />
        {!presenting && <TidySheet />}
        {!presenting && <Library />}
        {/* Link settings can open over the Library from a link row. */}
        {!presenting && <OnDemandSheets />}
        {!presenting && driveSaving && <DriveSaveDialog onClose={() => useUi.getState().setDriveSaving(false)} />}
        {!presenting && <SearchDialog />}
        {!presenting && <DetailDialog />}
        {!presenting && <BrowserReviewAsk />}
        {/* Last, so it is drawn over any open dialog and takes the focus from it. */}
        <StaleTabDialog />
        <RecoveryCopyDialog />
        {slackFinish && (
          <Suspense fallback={null}>
            <SlackFinishNotice outcome={slackFinish} onOutcome={setSlackFinish} onClose={() => setSlackFinish(null)} />
          </Suspense>
        )}
        {import.meta.env.VITE_TEAMS_NOTIFY === '1' && teamsFinish && (
          <Suspense fallback={null}>
            <TeamsFinishNotice outcome={teamsFinish} onOutcome={setTeamsFinish} onClose={() => setTeamsFinish(null)} />
          </Suspense>
        )}
        <Toasts />
      </div>
      {fileOver && (
        <div className="drop-hint" aria-hidden="true">
          <p>Drop the file to open it as a new diagram</p>
        </div>
      )}
    </ReactFlowProvider>
  )
}

/**
 * A diagram file dropped anywhere on the page opens as a new diagram. It watches for files only,
 * so dragging a block from the palette is left alone.
 */
function useFileDrop(ready: boolean): boolean {
  const [over, setOver] = useState(false)

  useEffect(() => {
    const carriesFiles = (event: DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes('Files')

    const onDragOver = (event: DragEvent) => {
      if (!carriesFiles(event)) return
      // Saying it is allowed is what lets the drop happen at all.
      event.preventDefault()
      if (!ready) return
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
      setOver(true)
    }
    const onDragLeave = (event: DragEvent) => {
      // Leaving for something else on the page is only crossing a boundary, not leaving the page.
      if (event.relatedTarget === null) setOver(false)
    }
    const onDrop = (event: DragEvent) => {
      if (!carriesFiles(event)) return
      event.preventDefault()
      setOver(false)
      const file = event.dataTransfer?.files[0]
      if (ready && file) void useDiagrams.getState().importFile(file)
    }

    window.addEventListener('dragover', onDragOver)
    window.addEventListener('dragleave', onDragLeave)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('dragleave', onDragLeave)
      window.removeEventListener('drop', onDrop)
    }
  }, [ready])

  return over
}

/** The theme is a data attribute on <html>, which is also how React Flow picks up its dark styles. */
function useTheme(theme: Theme): void {
  // "system" follows the computer, so it has to be asked again when the computer's setting changes.
  const [systemDark, setSystemDark] = useState(systemPrefersDark)
  useEffect(() => {
    if (theme !== 'system' || typeof window.matchMedia !== 'function') return
    const query = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => setSystemDark(query.matches)
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [theme])

  const resolved = resolvedTheme(theme, systemDark)
  useEffect(() => {
    document.documentElement.dataset.theme = resolved
  }, [resolved])
}

/** The keys that work anywhere on the page. It needs the canvas, so it sits inside the provider. */
function Shortcuts() {
  useShortcuts()
  return null
}
