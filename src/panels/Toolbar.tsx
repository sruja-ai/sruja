import { Eye, PanelRightClose, PanelRightOpen, Pencil, Play, Redo2, Share2, Undo2 } from 'lucide-react'
import { useMemo } from 'react'
import { useDiagram } from '../state/store.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { copyLinkToHere } from '../state/linkToHere.ts'
import { LEVEL_LABEL } from '../model/levels.ts'
import { loadSaved } from '../io/storage.ts'
import { sharingOn } from '../io/share.ts'
import { shareOf } from '../io/shareRecords.ts'
import { copyLinkLabel } from '../canvas/contextMenuItems.ts'
import { useNarrowWindow, usePhoneWindow } from '../state/layout.ts'
import { playableOf, present } from '../state/playback.ts'
import { useUi } from '../state/ui.ts'
import { carryOut } from './more.ts'
import { DiagramsMenu } from './DiagramsMenu.tsx'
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
  const canUndo = useDiagram((state) => state.history.past.length > 0)
  const canRedo = useDiagram((state) => state.history.future.length > 0)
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
            <IconButton label="Undo" shortcut="Ctrl/Cmd+Z" disabled={!canUndo} onClick={() => useDiagram.getState().undo()}>
              <Undo2 size={16} />
            </IconButton>
            <IconButton label="Redo" shortcut="Ctrl/Cmd+Shift+Z" disabled={!canRedo} onClick={() => useDiagram.getState().redo()}>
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
 * The breadcrumb: the diagrams gone through, each a way back that lands on the block that opened the
 * next, ending at the diagram on screen — the strip's last name — with the link to here under it
 * (spec 19, N.2b).
 */
function Trail() {
  const trail = useDiagrams((state) => state.trail)
  const openId = useDiagrams((state) => state.id)
  const name = useDiagrams((state) => state.name)
  const level = useDiagram((state) => state.model.level)
  // A window too narrow for the panels has no room to say the open diagram's name twice over: its
  // name is left to the button of the diagrams beside the strip, and the strip keeps the way back.
  const narrow = useNarrowWindow()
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
  // The kept diagrams are read once here, not once per crumb.
  const levels = useMemo(() => {
    const map = new Map<string, string | undefined>()
    for (const diagram of loadSaved().saved?.diagrams ?? []) map.set(diagram.id, diagram.model.level)
    map.set(openId, level)
    return map
  }, [openId, level, trail])
  const levelOf = (id: string) => levels.get(id)

  return (
    <nav className="topbar__trail" aria-label="The way here">
      {trail.map((stop, stopAt) => {
        const at = levelOf(stop.diagram)
        const last = stopAt === trail.length - 1
        return (
          <span key={stop.diagram} className="topbar__stop">
            <button type="button" className="topbar__crumb" title={`Back to "${stop.name}"`} onClick={() => void useDiagrams.getState().back(stop.diagram)}>
              <span className="topbar__crumb-name">{stop.name}</span>
              {at !== undefined && <span className="topbar__crumb-level">{LEVEL_LABEL[at as keyof typeof LEVEL_LABEL]}</span>}
            </button>
            {/* The arrow points on to the next crumb, so it goes with the last one where that is left out. */}
            {(!last || !narrow) && (
              <span className="topbar__crumb-arrow" aria-hidden="true">
                ›
              </span>
            )}
          </span>
        )
      })}
      {/* The last name: where you are. Not a way back, so it does not answer, and the link to here sits under it.
          A narrow window leaves it out: the button of the diagrams beside the strip says the same name, and the
          link to here is in a block's own menu. */}
      {!narrow && (
        <span className="topbar__stop">
          <span className="topbar__crumb topbar__crumb--here" title="This is the open diagram" aria-current="true">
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
