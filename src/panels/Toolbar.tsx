import { closeDiagrams } from './diagramSidebarState.ts'
import { focusNextFrame } from './focusNextFrame.ts'
import { ArrowLeft, ArrowUp, ChevronDown, PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen, Pencil, Redo2, Share2, Telescope, Undo2, Upload } from 'lucide-react'
import { useT } from '../i18n/useT.ts'
import { isUntitledSystemName } from '../io/untouchedSystem.ts'
import { useEffect, useMemo, useRef } from 'react'
import type { RefObject } from 'react'
import { useDiagram } from '../state/store.ts'
import { stepBackAny, stepForwardAny } from '../state/structural.ts'
import { useDiagrams, useDiagramsKept } from '../state/diagrams.ts'
import { LEVEL_LABEL } from '../model/levels.ts'
import { useOpenSystem } from '../state/useOpenSystem.ts'
import { wayTo } from '../io/systems.ts'
import { sharingOn } from '../io/share.ts'
import { usePublishOffer } from '../state/publishOffer.ts'
import { useNarrowWindow, useNoRoomForPanels, usePhoneWindow } from '../state/layout.ts'
import { LensSwitch } from './LensSwitch.tsx'
import { resumeDiagram, visitOverview } from '../state/overviewNavigation.ts'
import { useUi } from '../state/ui.ts'
import { editingLocked, useEditingLocked, useViewOnlyChrome } from '../state/editingLock.ts'
import { SystemSwitcher } from './SystemSwitcher.tsx'
import { useWhereItLives } from './whereItLives.ts'
import { WhereItLivesLine } from './WhereItLivesLine.tsx'
import { usePopover } from './popover.ts'
import { useUnseenWatched } from './useUnseenWatched.ts'
import { useWaitingDiscussions } from './useWaitingDiscussions.ts'
import { AccountMenu } from './AccountMenu.tsx'
import { IconButton } from './IconButton.tsx'
import { MoreMenu } from './MoreMenu.tsx'
import { brandButtonLabel, hasNews, nameButtonLabel, type LibraryNews } from './nameButtonLabel.ts'

/**
 * The bar across the top: the app, the way here — the tree's, with Up and the system's switcher — the diagram's name,
 * the one way into the Library, and what is wanted all the time: stepping back and forward, sharing when the page can,
 * presenting, and the review panel. Everything else is under More, so the bar stays quiet. The tools are on the canvas
 * itself. In view-friendly mode (default under 600px) editing buttons step aside behind one switch.
 */
export function Toolbar() {
  const panelOpen = useUi((state) => state.panelOpen)
  const locked = useEditingLocked()
  const viewOnly = useViewOnlyChrome()
  const diagramsOpen = useUi(state => state.paletteOpen)
  const overviewOpen = useUi((state) => state.overview)
  const phone = usePhoneWindow()
  const hasAccountButton = !useNoRoomForPanels()
  const openId = useDiagrams((state) => state.id)
  const links = useUi((state) => state.unseenWatched)
  const reviews = useUi((state) => state.waitingReviews)
  const news = { links, reviews, discussions: useWaitingDiscussions() }
  const publishOffer = usePublishOffer(openId)
  const homeButton = useRef<HTMLButtonElement>(null)
  const nameButton = useRef<HTMLButtonElement>(null)
  useUnseenWatched()

  // The same dispatch the chord uses: a structural step is undone by whichever way it is asked for.
  const steps = (
    <>
      <IconButton label="Undo" shortcut="Ctrl/Cmd+Z" onClick={() => void stepBackAny()}>
        <Undo2 size={16} />
      </IconButton>
      <IconButton label="Redo" shortcut="Ctrl/Cmd+Shift+Z" onClick={() => void stepForwardAny()}>
        <Redo2 size={16} />
      </IconButton>
    </>
  )

  return (
    <header className="topbar">
      <div className="topbar__brand">
        <button id="diagrams-toggle" className="icon-button" data-tip={diagramsOpen ? 'Hide diagrams' : 'Show diagrams'} type="button" aria-label={diagramsOpen ? 'Hide diagrams' : 'Show diagrams'}
          aria-expanded={diagramsOpen} onClick={() => {
            const ui = useUi.getState()
            if (diagramsOpen) closeDiagrams()
            else {
              if (!ui.paletteOpen) ui.togglePalette()
              focusNextFrame(() => document.getElementById('map-filter'))
            }
          }}>
          {diagramsOpen ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}
        </button>
        {!phone && <BrandButton buttonRef={homeButton} news={news} />}
        {overviewOpen ? (
          <>
            {phone && <Logo />}
            <SystemSwitcher />
          </>
        ) : (
          <>
            {!phone && <Crumbs focusAfterRemoval={homeButton} />}
            <NameBlock nameButton={nameButton} isPhone={phone} news={news} />
          </>
        )}
      </div>

      <LensSwitch />
      <div className="topbar__actions">
        {!overviewOpen && !locked && !phone && (
          <>
            {steps}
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
          <IconButton label="Review panel" pressed={panelOpen} onClick={event => {
            const keyboard = !panelOpen && event.detail === 0
            const ui = useUi.getState()
            if (!panelOpen && ui.tab === 'properties' && !ui.selected.nodes.length && !ui.selected.edges.length) ui.showReview()
            else ui.togglePanel()
            if (keyboard) focusNextFrame(() => document.querySelector<HTMLElement>('.inspector [aria-selected="true"][role="tab"]'))
          }}>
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
        {/* Below 1100 the button would cut the diagram's name or wrap the bar, so More has a row for the account. */}
        {hasAccountButton && <AccountMenu />}
      </div>

      {/* A phone has no room for these beside the name, so they take a second row, and only while the phone is drawing in.
          A previewed proposal holds the drawing without ending that mode: the row stays for the way here and where the
          diagram lives, since no cue on the first row says it there, and only the steps step aside. */}
      {phone && !overviewOpen && !viewOnly && (
        <div className="topbar__second">
          <Crumbs focusAfterRemoval={nameButton} />
          <WhereItLivesLine compact />
          {!locked && steps}
        </div>
      )}
    </header>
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

/** In view mode there is no editing row. The Library button carries a short cue and the sheet gives the full status. */
function PhoneStorage() {
  const { said } = useWhereItLives()
  return (
    <span id="phone-storage" className="topbar__storage">
      {said.compact ?? said.words}
    </span>
  )
}

/** The name of the open diagram (the Library button on phone, a quiet title on desktop where the brand button opens Library) and the line beside it. */
function NameBlock({ nameButton, isPhone, news }: { nameButton: RefObject<HTMLButtonElement | null>; isPhone: boolean; news: LibraryNews }) {
  const name = useDiagrams((state) => state.name)
  const level = useDiagram((state) => state.model.level)
  const id = useDiagrams(state => state.id)
  const system = useOpenSystem()
  const t = useT()
  const locked = useEditingLocked()
  const viewOnly = useViewOnlyChrome()

  const prompt = !locked && system?.rootDiagramId === id && isUntitledSystemName(system.name) && name === `${system.name} overview`
  return (
    <div className="topbar__named" data-naming={prompt || undefined}>
      {isPhone ? (
        <button type="button" ref={nameButton} className="topbar__diagram" aria-haspopup="dialog" aria-label={nameButtonLabel(name, news)} aria-describedby={viewOnly ? 'phone-storage' : undefined} onClick={() => useUi.getState().setLibrary(true)}>
          <Logo />
          {!prompt && <span className="topbar__title">
            <span className="topbar__diagram-name">{name}</span>
            {viewOnly && <PhoneStorage />}
          </span>}
          {/* The level the diagram is drawn at, from C4 (spec 12), when it is at one. */}
          {level !== undefined && <span className="topbar__level">{LEVEL_LABEL[level]}</span>}
          {hasNews(news) && <span className="topbar__dot" aria-hidden="true" />}
          <ChevronDown size={14} aria-hidden="true" />
        </button>
      ) : !prompt && (
        <div className="topbar__diagram">
          <span className="topbar__diagram-name">{name}</span>
          {/* The level the diagram is drawn at, from C4 (spec 12), when it is at one. */}
          {level !== undefined && <span className="topbar__level">{LEVEL_LABEL[level]}</span>}
        </div>
      )}
      {prompt && (
        <input key={id} id="draft-system-name" type="text" className="topbar__diagram topbar__diagram-name topbar__draft"
          placeholder={t(isPhone ? 'quickAdd.shortSystemName' : 'quickAdd.systemName')} aria-label={t('quickAdd.systemName')}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing) return
            if (event.key === 'Escape') event.currentTarget.value = ''
            if (event.key === 'Escape' || event.key === 'Enter') {
              event.preventDefault()
              event.stopPropagation()
              event.currentTarget.blur()
              document.querySelector<HTMLElement>('.app__canvas')?.focus()
            }
          }}
          onBlur={event => {
            const next = event.currentTarget.value.trim()
            event.currentTarget.value = ''
            const current = useDiagrams.getState()
            if (next && current.id === id && current.name === name && !editingLocked(useUi.getState())) current.rename(next, id)
          }} />
      )}
      {!isPhone && <WhereItLivesLine />}
    </div>
  )
}

/** The app mark and wordmark at the far left of the desktop bar: the single Library trigger on desktop. */
function BrandButton({ buttonRef, news }: { buttonRef: RefObject<HTMLButtonElement | null>; news: LibraryNews }) {
  return (
    <button
      type="button"
      ref={buttonRef}
      className="topbar__home"
      aria-haspopup="dialog"
      aria-label={brandButtonLabel(news)}
      title="Open Library"
      onClick={() => useUi.getState().setLibrary(true)}
    >
      <Logo />
      <span className="topbar__name">Sruja</span>
      {hasNews(news) && <span className="topbar__dot" aria-hidden="true" />}
    </button>
  )
}

/** The mark of the app: the same drawing as the icon of the browser's tab, `public/favicon.svg`. */
function Logo() {
  return <img className="topbar__logo" src={`${import.meta.env.BASE_URL}favicon.svg`} width="22" height="22" alt="" />
}
