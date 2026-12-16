import { ArrowUp, Eye, PanelRightClose, PanelRightOpen, Pencil, Play, Redo2, Share2, Undo2 } from 'lucide-react'
import { useEffect, useMemo, useRef } from 'react'
import { useDiagram } from '../state/store.ts'
import { stepBackAny, stepForwardAny } from '../state/structural.ts'
import { useDiagrams, useDiagramsKept, useSystemsKept } from '../state/diagrams.ts'
import { copyLinkToHere } from '../state/linkToHere.ts'
import { LEVEL_LABEL } from '../model/levels.ts'
import { stopsTo } from '../io/systems.ts'
import { sharingOn } from '../io/share.ts'
import { shareOf } from '../io/shareRecords.ts'
import { copyLinkLabel } from '../canvas/contextMenuItems.ts'
import { useNarrowWindow, usePhoneWindow } from '../state/layout.ts'
import { playableOf, present } from '../state/playback.ts'
import { useUi } from '../state/ui.ts'
import { carryOut } from './more.ts'
import { DiagramsMenu } from './DiagramsMenu.tsx'
import { SystemSwitcher } from './SystemSwitcher.tsx'
import { usePopover } from './popover.ts'
import { IconButton } from './IconButton.tsx'
import { MoreMenu } from './MoreMenu.tsx'
import { PacksMenu } from './PacksMenu.tsx'

/**
 * The bar across the top: the app, the open diagram, and what is wanted all the time: stepping back and forward,
 * the packs, sharing when the page can, presenting, and the review panel. Everything else is under More, so the bar
 * stays quiet. The tools are on the canvas itself. In view-friendly mode (default under 600px) editing buttons step
 * aside behind one switch.
 */
export function Toolbar() {
  const playable = useDiagram((state) => playableOf(state.model).length)
  const panelOpen = useUi((state) => state.panelOpen)
  const viewOnly = useUi((state) => state.viewOnly)
  const phone = usePhoneWindow()

  return (
    // The bar is told that the diagram is only being looked at, for under 600 wide its name and its buttons share a row then.
    <header className={viewOnly ? 'topbar topbar--viewing' : 'topbar'}>
      <div className="topbar__brand">
        <Logo />
        <span className="topbar__name">Sruja</span>
        <Trail />
        <DiagramsMenu />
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

            <PacksMenu />
          </>
        )}
        {/* Share is the app's offer to a stranger: on the bar where the page has a service to share through. */}
        {sharingOn() && (
          <IconButton label="Share" onClick={() => carryOut('share')}>
            <Share2 size={16} />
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
 * The breadcrumb: the way from the system's top to the diagram on screen, each name a way straight
 * there, the whole of it read from the tree the diagrams make — a diagram opened straight from the
 * Map says where it is, whatever way the person arrived. Up stands to the left of it, and a way
 * five segments long folds its middle into one "…", which opens the names it stands for. The
 * diagram on screen is the last name, marked as the page, with the link to here under it.
 */
function Trail() {
  const openId = useDiagrams((state) => state.id)
  const name = useDiagrams((state) => state.name)
  const level = useDiagram((state) => state.model.level)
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
  const segments = (system === undefined ? 0 : 1) + way.length + 1
  const folded = segments > (narrow ? 2 : 4)
  const shown = folded ? (narrow ? [] : way.slice(0, 1)) : way
  const hidden = folded ? way.slice(shown.length) : []
  // The copy-link wording is the one predicate's answer — the open diagram is served by a share
  // (spec 19, N.2b) — worked out at each draw. The Share sheet is watched beside the diagram, so a
  // link made in it is followed the moment the sheet closes.
  const sheetOpen = useUi((state) => state.sharing)
  const chosen = useUi((state) => state.selected.nodes)
  const label = useMemo(() => {
    // Read so the wording is worked out again when the sheet closes, which is what this draw follows.
    void sheetOpen
    return copyLinkLabel(shareOf(openId) !== null)
  }, [openId, sheetOpen])
  // Each level's C4 label sits under its name, so the bar says both where and how deep (spec 19, N.2b).
  const levels = useMemo(() => {
    const map = new Map<string, string | undefined>()
    for (const diagram of kept) map.set(diagram.id, diagram.model.level)
    map.set(openId, level)
    return map
  }, [kept, openId, level])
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
      {/* The last name: where you are. Not a way back, so it does not answer, and the link to here sits under it.
          A narrow window leaves it out: the button of the diagrams beside it says the same name, and
          the link to here is in a block's own menu. */}
      {!narrow && (
        <span className="topbar__stop">
          <span className="topbar__crumb topbar__crumb--here" title="This is the open diagram" aria-current="page">
            <span className="topbar__crumb-name">{name}</span>
            {level !== undefined && <span className="topbar__crumb-level">{LEVEL_LABEL[level]}</span>}
            <button type="button" className="topbar__crumb-link" aria-label={label} onClick={() => void copyLinkToHere(chosen.length === 1 ? chosen[0] : undefined)}>
              {label}
            </button>
          </span>
        </span>
      )}
    </nav>
  )
}

/** The mark of the app: the same drawing as the icon of the browser's tab, `public/favicon.svg`. */
function Logo() {
  return <img className="topbar__logo" src={`${import.meta.env.BASE_URL}favicon.svg`} width="22" height="22" alt="" />
}
