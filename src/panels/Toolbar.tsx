import { ArrowUp, ChevronDown, Eye, Link2, PanelRightClose, PanelRightOpen, Pencil, Play, Redo2, Share2, Undo2, Upload } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useDiagram } from '../state/store.ts'
import { stepBackAny, stepForwardAny } from '../state/structural.ts'
import { publishBundleOf, useDiagrams, useDiagramsKept, useSystemsKept } from '../state/diagrams.ts'
import { copyLinkToHere } from '../state/linkToHere.ts'
import { LEVEL_LABEL } from '../model/levels.ts'
import { stopsTo } from '../io/systems.ts'
import { diffDesigns, publishedAside } from '../io/compare.ts'
import type { PublishedEntry } from '../io/compare.ts'
import { downloadDiagram } from '../io/importExport.ts'
import { providerOf } from '../io/files/providers.ts'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import { listWatching, sharingOn } from '../io/share.ts'
import { shareOf } from '../io/shareRecords.ts'
import { originOf, ownedRecordOf } from '../state/teamLinks.ts'
import { useTeamHead } from '../state/teamHead.ts'
import { copyLinkLabel } from '../canvas/contextMenuItems.ts'
import { useNarrowWindow, usePhoneWindow } from '../state/layout.ts'
import { fileWriteCurrent } from '../state/diagramFiles.ts'
import { playableOf, present } from '../state/playback.ts'
import { useUi } from '../state/ui.ts'
import { unseenCount } from './more.ts'
import type { WhereItLivesAct } from './whereItLives.ts'
import { whereItLives } from './whereItLives.ts'
import { openVersionAt } from './linkOpen.ts'
import { SystemSwitcher } from './SystemSwitcher.tsx'
import { usePopover } from './popover.ts'
import { IconButton } from './IconButton.tsx'
import { MoreMenu } from './MoreMenu.tsx'
import { nameButtonLabel } from './nameButtonLabel.ts'

/**
 * The bar across the top: the app, the way here — the tree's, with Up and the system's switcher — the diagram's name,
 * the one way into the Library, and what is wanted all the time: stepping back and forward, sharing when the page can,
 * presenting, and the review panel. Everything else is under More, so the bar stays quiet. The tools are on the canvas
 * itself. In view-friendly mode (default under 600px) editing buttons step aside behind one switch.
 */
export function Toolbar() {
  const playable = useDiagram((state) => playableOf(state.model).length)
  const panelOpen = useUi((state) => state.panelOpen)
  const viewOnly = useUi((state) => state.viewOnly)
  const phone = usePhoneWindow()
  const openId = useDiagrams((state) => state.id)
  const publishOffer = usePublishOffer(openId)
  useUnseenWatched()

  return (
    // The bar is told that the diagram is only being looked at, for under 600 wide its name and its buttons share a row then.
    <header className={viewOnly ? 'topbar topbar--viewing' : 'topbar'}>
      <div className="topbar__brand">
        <Logo />
        <Place />
      </div>

      <div className="topbar__actions">
        {!viewOnly && (
          <>
            {/* The same dispatch the chord uses: a structural step is undone by whichever way it is asked for. */}
            <IconButton label="Undo" shortcut="Ctrl/Cmd+Z" onClick={() => void stepBackAny()}>
              <Undo2 size={16} />
            </IconButton>
            <IconButton label="Redo" shortcut="Ctrl/Cmd+Shift+Z" onClick={() => void stepForwardAny()}>
              <Redo2 size={16} />
            </IconButton>

            <span className="topbar__divider" />
          </>
        )}
        {/* Share, or Publish where the diagram's team link is this person's own: a labelled button, not an icon alone,
            on the bar where the page has a service to share through. */}
        {sharingOn() && (
          <IconButton label={publishOffer ? 'Publish' : 'Share'} onClick={() => (publishOffer ? useUi.getState().setPublishing(true) : useUi.getState().setSharing(true))}>
            {publishOffer ? <Upload size={16} /> : <Share2 size={16} />}
          </IconButton>
        )}
        {/* With no scenario recorded there is nothing to play. The Flows tab is where one is recorded. */}
        {playable > 0 && (
          <IconButton label="Present a scenario" shortcut="Ctrl/Cmd+Enter" onClick={() => present()}>
            <Play size={16} />
          </IconButton>
        )}
        {/* The review panel has a button of its own, as the blocks panel has on the canvas. In a window too narrow for
            both beside the canvas it starts put away, and the questions are what the app is for. */}
        <IconButton label="Review panel" pressed={panelOpen} onClick={() => useUi.getState().togglePanel()}>
          {panelOpen ? <PanelRightClose size={16} /> : <PanelRightOpen size={16} />}
        </IconButton>
        {/* On a phone, switch freely between view-friendly mode and editing. */}
        {(viewOnly || phone) && (
          <IconButton label={viewOnly ? 'Edit diagram' : 'View only'} onClick={() => useUi.getState().toggleViewOnly()}>
            {viewOnly ? <Pencil size={16} /> : <Eye size={16} />}
          </IconButton>
        )}
        <MoreMenu />
      </div>
    </header>
  )
}

/**
 * Whether the open diagram's team link is this person's own, confirmed: this browser published from
 * it, and a Workspace account is in. A matching title alone proves nothing, and where the ownership
 * or the sign-in is uncertain the bar offers Share, whose choice offers the sign-in. It is read
 * again whenever the sign-in changes, and whenever a sheet that may publish has closed.
 */
function usePublishOffer(openId: string): boolean {
  const sharing = useUi((state) => state.sharing)
  const publishing = useUi((state) => state.publishing)
  // Who is in now, and again whenever the sign-in changes under the bar.
  const [who, setWho] = useState(() => firebaseAuth().current())
  useEffect(() => firebaseAuth().whenChanged(setWho), [])

  const from = useMemo(() => {
    // Read so the offer is worked out again when a sheet that may publish has closed.
    void sharing
    void publishing
    return originOf(openId)
  }, [openId, sharing, publishing])
  const record = from !== null ? ownedRecordOf(from.share) : null
  return record !== null && Boolean(who?.hd)
}

/**
 * Where the diagram is named, once: the way here above it — Up, the system's switcher, and the tree's
 * crumbs, folded where they do not fit — and under the name the quiet line that says where it stands
 * and shares the way here.
 */
function Place() {
  return (
    <>
      <Crumbs />
      <NameBlock />
    </>
  )
}

/**
 * The way here: the tree's, not the visit's — a diagram opened straight from the Map says where it
 * is, whatever way the person arrived. Up stands at the left, the system's switcher beside it, and a
 * way five segments long folds its middle into one "…", which opens the names it stands for. The
 * diagram on screen is named once, by the name block beside this way — it is no crumb here.
 */
function Crumbs() {
  const openId = useDiagrams((state) => state.id)
  const name = useDiagrams((state) => state.name)
  // The kept diagrams are read once here, not once per crumb; the systems with them.
  const kept = useDiagramsKept()
  const systems = useSystemsKept()
  // The way is the tree's: the diagrams above the open one, the top first, each naming the block
  // that leads on towards the open one.
  const way = useMemo(() => stopsTo(openId, kept), [openId, kept])
  const system = useMemo(() => {
    const own = kept.find((diagram) => diagram.id === openId)
    return own === undefined ? undefined : systems[own.systemId]
  }, [kept, systems, openId])
  // A window too narrow for the panels folds the way earlier: Up, the system and the diagram on
  // screen stay, and the ancestors are the fold's to tell.
  const narrow = useNarrowWindow()
  const segments = (system === undefined ? 0 : 1) + way.length
  const folded = segments > (narrow ? 1 : 4)
  const shown = folded ? (narrow ? [] : way.slice(0, 1)) : way
  const hidden = folded ? way.slice(shown.length) : []
  // Each level's C4 label sits under its name, so the bar says both where and how deep (spec 19, N.2b).
  const levels = useMemo(() => {
    const map = new Map<string, string | undefined>()
    for (const diagram of kept) map.set(diagram.id, diagram.model.level)
    return map
  }, [kept])
  const levelOf = (id: string) => levels.get(id)
  const fold = usePopover()
  // The fold's rows take the keys like any menu's: the first is focused as the sheet opens, and the
  // arrows walk from there. Enter does what a press does; Escape closes, and the popover gives the
  // focus back to the fold.
  const foldRows = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (!fold.open) return
    foldRows.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
  }, [fold.open])
  const walkFold = (event: React.KeyboardEvent) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    const rows = Array.from(foldRows.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])
    const at = rows.indexOf(document.activeElement as HTMLElement)
    if (at === -1) return
    event.preventDefault()
    rows[(at + (event.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length]?.focus()
  }

  const crumb = (stop: (typeof way)[number], key: string) => {
    const at = levelOf(stop.diagram)
    return (
      <span key={key} className="topbar__stop">
        <button type="button" className="topbar__crumb" title={`Open "${stop.name}"`} onClick={() => void useDiagrams.getState().open(stop.diagram, { pick: stop.block ?? undefined })}>
          <span className="topbar__crumb-name">{stop.name}</span>
          {at !== undefined && <span className="topbar__crumb-level">{LEVEL_LABEL[at as keyof typeof LEVEL_LABEL]}</span>}
        </button>
        <span className="topbar__crumb-arrow" aria-hidden="true">
          ›
        </span>
      </span>
    )
  }

  return (
    <nav className="topbar__trail" aria-label="The way here">
      {/* Up, at the left of the way: the diagram the tree names above this one, nothing at the top. */}
      <span className="topbar__stop">
        <IconButton label="Open the diagram above" shortcut="Alt+↑" disabled={way.length === 0} onClick={() => void useDiagrams.getState().up()}>
          <ArrowUp size={16} />
        </IconButton>
        <span className="topbar__crumb-arrow" aria-hidden="true">
          ›
        </span>
      </span>
      {system !== undefined && (
        <span className="topbar__stop">
          <SystemSwitcher />
          <span className="topbar__crumb-arrow" aria-hidden="true">
            ›
          </span>
        </span>
      )}
      {shown.map((stop) => crumb(stop, stop.diagram))}
      {folded && (
        <span className="topbar__stop">
          <div className="topbar__fold" ref={fold.root}>
            <button
              type="button"
              className="topbar__crumb topbar__crumb-fold"
              aria-label={`Diagrams between "${(shown.at(-1) ?? { name: system?.name })!.name}" and "${name}"`}
              aria-expanded={fold.open}
              aria-haspopup="menu"
              onClick={fold.toggle}
            >
              …
            </button>
            {fold.open && (
              <div className="popover popover--left" role="menu" ref={foldRows} onKeyDown={walkFold}>
                {hidden.map((stop) => (
                  <button
                    key={stop.diagram}
                    type="button"
                    className="more__row"
                    role="menuitem"
                    onClick={() => {
                      fold.close()
                      void useDiagrams.getState().open(stop.diagram, { pick: stop.block ?? undefined })
                    }}
                  >
                    <span className="menu__label">{stop.name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <span className="topbar__crumb-arrow" aria-hidden="true">
            ›
          </span>
        </span>
      )}
    </nav>
  )
}

/** The name of the open diagram, the one button that opens the Library, and the quiet line under it. */
function NameBlock() {
  const name = useDiagrams((state) => state.name)
  const level = useDiagram((state) => state.model.level)
  const openId = useDiagrams((state) => state.id)
  const unseen = useUi((state) => state.unseenWatched)
  const saved = useUi((state) => state.saved)
  const linkedFile = useDiagrams((state) => state.file)
  const model = useDiagram((state) => state.model)
  // The copy-link wording is the one predicate's answer — the open diagram is served by a share
  // (spec 19, N.2b) — worked out at each draw. The Share sheet is watched beside the diagram, so a
  // link made in it is followed the moment the sheet closes.
  const sheetOpen = useUi((state) => state.sharing)
  const publishing = useUi((state) => state.publishing)
  const settingsFor = useUi((state) => state.linkSettings)
  const chosen = useUi((state) => state.selected.nodes)
  const { record, changed } = useMemo(() => {
    // Read so the wording is worked out again when a sheet that may have moved a link closes, and
    // so the mark of what would go out is taken against the drawing as it stands now: the model is
    // the ask's own key, named here so the recompute is said in the open.
    void sheetOpen
    void publishing
    void settingsFor
    void model
    const share = shareOf(openId)
    return { record: share, changed: share ? { changed: share.of !== useDiagrams.getState().toShare().of } : null }
  }, [openId, sheetOpen, publishing, settingsFor, model])
  const label = useMemo(() => copyLinkLabel(record !== null), [record])

  // Where the diagram lives: the file, the link, the team link and the save, as the app knows them.
  const origin = useMemo(() => {
    // Watched beside the drawing and the sheets: where it lives changes when either does.
    void model
    void sheetOpen
    void publishing
    void settingsFor
    const from = originOf(openId)
    if (from === null) return null
    return { share: from.share, version: from.version, own: ownedRecordOf(from.share) !== null }
  }, [openId, model, sheetOpen, publishing, settingsFor])
  const head = useTeamHead((state) => state.head)
  // How much of what is on screen has not gone out, said only where the link's own last publish can
  // be read. Whether changes stand at all is the published bundle's own word: every drawing's name,
  // its place and its content, compared whole as the link carries them — so a question put aside, a
  // drawing checked, a level moved, a block shifted, anything the publish takes along, is a change
  // however little the blocks and connections moved. The number is the detailed diff's to say where
  // it can count it; where it cannot, the line stays vague rather than countless. Read again when a
  // sheet that may publish has closed, so "the latest" follows a publish at once.
  const changes = useMemo(() => {
    void sheetOpen
    void publishing
    void settingsFor
    if (origin === null || !origin.own) return undefined
    const record = ownedRecordOf(origin.share)
    if (record === null) return undefined
    let bundle: { diagrams?: PublishedEntry[] }
    try {
      bundle = JSON.parse(record.diagramJson) as { diagrams?: PublishedEntry[] }
    } catch {
      return undefined
    }
    // The link ships the whole system, so the comparison is the whole system's — against exactly
    // what a publish would carry now: the drawings this one opens beneath, selected, brought up to
    // date and rebased as the publish selects them, the open one read live. What this browser keeps
    // of other systems says nothing here.
    const diagrams = Array.isArray(bundle.diagrams) ? bundle.diagrams : []
    if (diagrams.length === 0) return undefined
    const kept = publishBundleOf(openId, model)
    const aside = publishedAside(diagrams, kept)
    if (aside.same) return 0
    let changes = 0
    for (const one of diagrams) {
      if (typeof one?.id !== 'string') {
        changes += 1
        continue
      }
      const live = kept.find((has) => has.id === one.id)
      if (live === undefined || typeof one.model !== 'object' || one.model === null) continue
      const diff = diffDesigns(one.model as Parameters<typeof diffDesigns>[0], live.model)
      changes +=
        diff.blocksAdded.length +
        diff.blocksRemoved.length +
        diff.blocksRenamed.length +
        diff.blocksChanged.length +
        diff.connectionsAdded.length +
        diff.connectionsRemoved.length +
        diff.connectionsChanged.length +
        diff.diagramsBeneathAdded.length +
        diff.commentsAdded.length +
        diff.commentsRemoved.length +
        diff.commentsChanged.length +
        diff.flowsAdded.length +
        diff.flowsRemoved.length +
        diff.flowsChanged.length
    }
    return changes > 0 ? changes : undefined
  }, [origin, openId, model, sheetOpen, publishing, settingsFor])
  // The file, with whether the linked file was last confirmed written with what is on screen now:
  // "Saved to" says a write, a link alone — or the browser's autosave — does not. Read again when a
  // sheet that may save or link a file has closed.
  const file = useMemo(() => {
    void sheetOpen
    void publishing
    void settingsFor
    if (linkedFile === null) return null
    return {
      name: linkedFile.name,
      label: providerOf(linkedFile.provider)?.label ?? linkedFile.provider,
      written: fileWriteCurrent(openId, model),
    }
  }, [linkedFile, openId, model, sheetOpen, publishing, settingsFor])
  const said = whereItLives({ saved, file, share: changed, origin, head, changes })

  // The click goes where the words point: every one to a place that already exists.
  const doAct = (act: WhereItLivesAct) => {
    if (act === 'library') useUi.getState().setLibrary(true)
    else if (act === 'save') void useDiagrams.getState().save()
    else if (act === 'download') downloadDiagram(useDiagram.getState().model, name)
    else if (act === 'latest' && origin !== null && head !== null) void openVersionAt(origin.share, head.version, head.landing)
    else useUi.getState().setSharing(true)
  }

  return (
    <div className="topbar__named">
      <button type="button" className="topbar__diagram" aria-haspopup="dialog" aria-label={nameButtonLabel(name, unseen)} onClick={() => useUi.getState().setLibrary(true)}>
        <span className="topbar__diagram-name">{name}</span>
        {/* The level the diagram is drawn at, from C4 (spec 12), when it is at one. */}
        {level !== undefined && <span className="topbar__level">{LEVEL_LABEL[level]}</span>}
        {unseen > 0 && <span className="topbar__dot" aria-hidden="true" />}
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      <span className="topbar__line-row">
        <button type="button" className="topbar__line" title={said.title} onClick={() => doAct(said.act)}>
          {said.words}
        </button>
        <button type="button" className="topbar__line-icon" aria-label={label} title={label} onClick={() => void copyLinkToHere(chosen.length === 1 ? chosen[0] : undefined)}>
          <Link2 size={12} aria-hidden="true" />
        </button>
      </span>
    </div>
  )
}

/**
 * How many watched links have something not seen: asked where the page can share and someone is in, once, and again
 * when a sheet that marks a link seen has closed. The dot on the name says it; the seen rules clear it by the next ask.
 */
function useUnseenWatched(): void {
  const openId = useDiagrams((state) => state.id)
  const library = useUi((state) => state.library)
  const sharing = useUi((state) => state.sharing)

  useEffect(() => {
    if (!sharingOn() || firebaseAuth().current() === null) return
    let live = true
    void (async () => {
      const token = await firebaseAuth().idToken()
      if (!token || !live) return
      const heard = await listWatching(token)
      if (live && heard.ok) useUi.getState().setUnseenWatched(unseenCount(heard.value))
    })()
    return () => {
      live = false
    }
  }, [openId, library, sharing])
}

/** The mark of the app: the same drawing as the icon of the browser's tab, `public/favicon.svg`. */
function Logo() {
  return <img className="topbar__logo" src={`${import.meta.env.BASE_URL}favicon.svg`} width="22" height="22" alt="" />
}
