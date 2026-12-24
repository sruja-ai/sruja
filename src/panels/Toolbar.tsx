import { ArrowLeft, ArrowUp, ChevronDown, Link2, PanelRightClose, PanelRightOpen, Pencil, Play, Redo2, Share2, Telescope, Undo2, Upload } from 'lucide-react'
import { useEffect, useMemo, useRef } from 'react'
import type { RefObject } from 'react'
import { useDiagram } from '../state/store.ts'
import { stepBackAny, stepForwardAny } from '../state/structural.ts'
import { useDiagrams, useDiagramsKept } from '../state/diagrams.ts'
import { copyLinkToHere } from '../state/linkToHere.ts'
import { LEVEL_LABEL } from '../model/levels.ts'
import { useOpenSystem } from '../state/useOpenSystem.ts'
import { wayTo } from '../io/systems.ts'
import { downloadDiagram } from '../io/importExport.ts'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import { listWatching, sharingOn } from '../io/share.ts'
import { usePublishOffer } from '../state/publishOffer.ts'
import { useNarrowWindow, usePhoneWindow } from '../state/layout.ts'
import { playableOf, present } from '../state/playback.ts'
import { resumeDiagram, visitOverview } from '../state/overviewNavigation.ts'
import { useUi } from '../state/ui.ts'
import { unseenCount } from './more.ts'
import type { WhereItLivesAct } from './whereItLives.ts'
import { useWhereItLives } from './whereItLives.ts'
import { openVersionAt } from './linkOpen.ts'
import { SystemSwitcher } from './SystemSwitcher.tsx'
import { usePopover } from './popover.ts'
import { IconButton } from './IconButton.tsx'
import { MoreMenu } from './MoreMenu.tsx'
import { brandButtonLabel, nameButtonLabel } from './nameButtonLabel.ts'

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
  const overviewOpen = useUi((state) => state.overview)
  const phone = usePhoneWindow()
  const openId = useDiagrams((state) => state.id)
  const unseen = useUi((state) => state.unseenWatched)
  const publishOffer = usePublishOffer(openId)
  const homeButton = useRef<HTMLButtonElement>(null)
  useUnseenWatched()

  return (
    // The bar is told that the diagram is only being looked at, for under 600 wide its name and its buttons share a row then.
    <header className={viewOnly ? 'topbar topbar--viewing' : 'topbar'}>
      <div className="topbar__brand">
        {!phone && <BrandButton buttonRef={homeButton} unseen={unseen} />}
        {overviewOpen ? (
          <>
            {phone && <Logo />}
            <SystemSwitcher />
          </>
        ) : (
          <Place phone={phone} focusAfterRemoval={phone ? undefined : homeButton} />
        )}
      </div>

      <div className="topbar__actions">
        {!overviewOpen && !viewOnly && (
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
            on the bar where the page has a service to share through. On a phone the More sheet offers the same, and
            the bar keeps to the few things a small screen can name. */}
        {!overviewOpen && sharingOn() && !phone && (
          <IconButton label={publishOffer ? 'Publish' : 'Share'} onClick={() => (publishOffer ? useUi.getState().setPublishing(true) : useUi.getState().setSharing(true))}>
            {publishOffer ? <Upload size={16} /> : <Share2 size={16} />}
          </IconButton>
        )}
        {/* With no scenario recorded there is nothing to play. The Flows tab is where one is recorded. On a phone the
            canvas keeps the way into a talk, so the bar need not. */}
        {!overviewOpen && playable > 0 && !phone && (
          <IconButton label="Present a scenario" shortcut="Ctrl/Cmd+Enter" onClick={() => present()}>
            <Play size={16} />
          </IconButton>
        )}
        {/* The switch between the drawing and the overview, named on both sides where there is room
            to name them — the overview is not a side a reader should have to discover by an icon
            alone. On a phone the bar keeps its width, so the switch is one button, named in words,
            and it says where it goes: to the overview, or back to the drawing. */}
        {phone ? (
          <button type="button" id="topbar-overview" className="topbar__overview" aria-label={overviewOpen ? 'Back to the diagram' : 'System overview'} aria-pressed={overviewOpen} onClick={() => (overviewOpen ? resumeDiagram() : visitOverview())}>
            {overviewOpen ? <ArrowLeft size={16} aria-hidden="true" /> : <Telescope size={16} aria-hidden="true" />}
            <span>{overviewOpen ? 'Diagram' : 'Overview'}</span>
          </button>
        ) : (
          <div className="topbar__switch" role="group" aria-label="The drawing, or the overview">
            <button type="button" id="topbar-diagram" className="topbar__switch-side" aria-pressed={!overviewOpen} onClick={resumeDiagram}>
              Diagram
            </button>
            <button type="button" id="topbar-overview" className="topbar__switch-side" aria-pressed={overviewOpen} onClick={() => visitOverview()}>
              Overview
            </button>
          </div>
        )}
        {/* The review panel has a button of its own, as the blocks panel has on the canvas. In a window too narrow for
            both beside the canvas it starts put away, and the questions are what the app is for. */}
        {!overviewOpen && (
          <IconButton label="Review panel" pressed={panelOpen} onClick={() => useUi.getState().togglePanel()}>
            {panelOpen ? <PanelRightClose size={16} /> : <PanelRightOpen size={16} />}
          </IconButton>
        )}
        {/* On a phone the switch between looking and drawing is a named row of the More sheet, where the bar has no room
            to name it. On a wider window it stands on the bar while the diagram is only looked at. */}
        {!overviewOpen && viewOnly && !phone && (
          <IconButton label="Edit diagram" onClick={() => useUi.getState().toggleViewOnly()}>
            <Pencil size={16} />
          </IconButton>
        )}
        <MoreMenu />
      </div>
    </header>
  )
}

/**
 * Where the diagram is named, once: the way here above it — Up, the system's switcher, and the tree's
 * crumbs, folded where they do not fit — and with the name the quiet line that says where it stands
 * and shares the way here.
 */
function Place({ phone, focusAfterRemoval }: { phone: boolean; focusAfterRemoval?: RefObject<HTMLButtonElement | null> }) {
  const nameButton = useRef<HTMLButtonElement>(null)
  return (
    <>
      <Crumbs focusAfterRemoval={focusAfterRemoval ?? nameButton} />
      <NameBlock nameButton={nameButton} isPhone={phone} />
    </>
  )
}

/**
 * The way here: the tree's, not the visit's — a diagram opened straight from the Map says where it
 * is, whatever way the person arrived. Up stands at the left, the system's switcher beside it, and a
 * way five segments long folds its middle into one "…", which opens the names it stands for. The
 * diagram on screen is named once, by the name block beside this way — it is no crumb here.
 */
function Crumbs({ focusAfterRemoval }: { focusAfterRemoval: RefObject<HTMLButtonElement | null> }) {
  const openId = useDiagrams((state) => state.id)
  const name = useDiagrams((state) => state.name)
  // The kept diagrams are read once here, not once per crumb; the systems with them.
  const kept = useDiagramsKept()
  const system = useOpenSystem()
  // The way is the tree's: the diagrams above the open one, the top first, each naming the block
  // that leads on towards the open one. A named view opened from a block keeps that block as its
  // way up, even where the tree hangs it from another (roadmap #199).
  const trail = useDiagrams((state) => state.trail)
  const way = useMemo(() => wayTo(openId, kept, trail), [openId, kept, trail])
  // A window too narrow for the panels folds the way earlier: Up, the system and the diagram on
  // screen stay, and the ancestors are the fold's to tell.
  const narrow = useNarrowWindow()
  // At the top of a system whose drawing carries the system's name, the name block beside this way already says it.
  const switcher = system !== undefined && !(way.length === 0 && system.name === name)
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

  const crumb = (stop: (typeof way)[number], key: string, at: number) => {
    const level = levelOf(stop.diagram)
    const levelName = level === undefined ? undefined : LEVEL_LABEL[level as keyof typeof LEVEL_LABEL]
    // The switcher beside it says this name already, so the crumb is named by the level, or by its place where it has none.
    const saidAlready = stop.name === system?.name
    return (
      <span key={key} className="topbar__stop">
        <button
          type="button"
          className="topbar__crumb"
          title={`Open "${stop.name}"`}
          // The trail above this crumb goes with the open, so a named view earlier in the way keeps
          // its opener instead of being rebuilt from the tree (roadmap #199).
          onClick={() => void useDiagrams.getState().open(stop.diagram, { pick: stop.block ?? undefined, trail: way.slice(0, at) })}
        >
          <span className={saidAlready ? 'visually-hidden' : 'topbar__crumb-name'}>{stop.name}</span>
          {saidAlready ? <span className="topbar__crumb-name">{levelName ?? 'Top diagram'}</span> : levelName && <span className="topbar__crumb-level">{levelName}</span>}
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
      {switcher && (
        <span className="topbar__stop">
          {/* Renaming the system to this diagram's name takes the switcher away, so the Library button gets the focus. */}
          <SystemSwitcher focusAfterRemoval={focusAfterRemoval} />
          <span className="topbar__crumb-arrow" aria-hidden="true">
            ›
          </span>
        </span>
      )}
      {shown.map((stop, at) => crumb(stop, stop.diagram, at))}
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
                {hidden.map((stop, at) => (
                  <button
                    key={stop.diagram}
                    type="button"
                    className="more__row"
                    role="menuitem"
                    onClick={() => {
                      fold.close()
                      void useDiagrams.getState().open(stop.diagram, { pick: stop.block ?? undefined, trail: way.slice(0, shown.length + at) })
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

/** The name of the open diagram (the Library button on phone, a quiet title on desktop where the brand button opens Library) and the line beside it. */
function NameBlock({ nameButton, isPhone }: { nameButton: RefObject<HTMLButtonElement | null>; isPhone: boolean }) {
  const name = useDiagrams((state) => state.name)
  const level = useDiagram((state) => state.model.level)
  const unseen = useUi((state) => state.unseenWatched)
  const chosen = useUi((state) => state.selected.nodes)
  const { said, label, origin, head } = useWhereItLives()

  // The click goes where the words point: every one to a place that already exists.
  const doAct = (act: Exclude<WhereItLivesAct, 'library'>) => {
    if (act === 'save') void useDiagrams.getState().save()
    else if (act === 'download') downloadDiagram(useDiagram.getState().model, name)
    else if (act === 'latest' && origin !== null && head !== null) void openVersionAt(origin.share, head.version, head.landing)
    else useUi.getState().setSharing(true)
  }

  return (
    <div className="topbar__named">
      {isPhone ? (
        <button type="button" ref={nameButton} className="topbar__diagram" aria-haspopup="dialog" aria-label={nameButtonLabel(name, unseen)} onClick={() => useUi.getState().setLibrary(true)}>
          <Logo />
          <span className="topbar__diagram-name">{name}</span>
          {/* The level the diagram is drawn at, from C4 (spec 12), when it is at one. */}
          {level !== undefined && <span className="topbar__level">{LEVEL_LABEL[level]}</span>}
          {unseen > 0 && <span className="topbar__dot" aria-hidden="true" />}
          <ChevronDown size={14} aria-hidden="true" />
        </button>
      ) : (
        <div className="topbar__diagram">
          <span className="topbar__diagram-name">{name}</span>
          {/* The level the diagram is drawn at, from C4 (spec 12), when it is at one. */}
          {level !== undefined && <span className="topbar__level">{LEVEL_LABEL[level]}</span>}
        </div>
      )}
      <span className="topbar__line-row">
        {(() => {
          const { act } = said
          return act === 'library' ? (
            <span className="topbar__line" title={said.words}>
              {said.words}
            </span>
          ) : (
            <button type="button" className="topbar__line" title={said.title} onClick={() => doAct(act)}>
              {said.words}
            </button>
          )
        })()}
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

/** The app mark and wordmark at the far left of the desktop bar: the single Library trigger on desktop. */
function BrandButton({ buttonRef, unseen }: { buttonRef: RefObject<HTMLButtonElement | null>; unseen: number }) {
  return (
    <button
      type="button"
      ref={buttonRef}
      className="topbar__home"
      aria-haspopup="dialog"
      aria-label={brandButtonLabel(unseen)}
      title="Open Library"
      onClick={() => useUi.getState().setLibrary(true)}
    >
      <Logo />
      <span className="topbar__name">Sruja</span>
      {unseen > 0 && <span className="topbar__dot" aria-hidden="true" />}
    </button>
  )
}

/** The mark of the app: the same drawing as the icon of the browser's tab, `public/favicon.svg`. */
function Logo() {
  return <img className="topbar__logo" src={`${import.meta.env.BASE_URL}favicon.svg`} width="22" height="22" alt="" />
}
