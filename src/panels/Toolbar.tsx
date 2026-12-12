import { Play, Redo2, Undo2 } from 'lucide-react'
import { useDiagram } from '../state/store.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { playableOf, present } from '../state/playback.ts'
import { DiagramsMenu } from './DiagramsMenu.tsx'
import { IconButton } from './IconButton.tsx'
import { MoreMenu } from './MoreMenu.tsx'
import { PacksMenu } from './PacksMenu.tsx'

/**
 * The bar across the top: the app, the open diagram, and what is wanted all the time: stepping back and forward,
 * the packs, and presenting. Everything else is under More, so the bar stays quiet. The tools are on the canvas itself.
 */
export function Toolbar() {
  const canUndo = useDiagram((state) => state.history.past.length > 0)
  const canRedo = useDiagram((state) => state.history.future.length > 0)
  const playable = useDiagram((state) => playableOf(state.model).length)

  return (
    <header className="topbar">
      <div className="topbar__brand">
        <Logo />
        <span className="topbar__name">Sruja</span>
        <Trail />
        <DiagramsMenu />
      </div>

      <div className="topbar__actions">
        <IconButton label="Undo" shortcut="Ctrl/Cmd+Z" disabled={!canUndo} onClick={() => useDiagram.getState().undo()}>
          <Undo2 size={16} />
        </IconButton>
        <IconButton label="Redo" shortcut="Ctrl/Cmd+Shift+Z" disabled={!canRedo} onClick={() => useDiagram.getState().redo()}>
          <Redo2 size={16} />
        </IconButton>

        <span className="topbar__divider" />

        <PacksMenu />
        {/* With no scenario recorded there is nothing to play. The Flows tab is where one is recorded. */}
        {playable > 0 && (
          <IconButton label="Present a scenario" shortcut="Ctrl/Cmd+Enter" onClick={() => present()}>
            <Play size={16} />
          </IconButton>
        )}
        <MoreMenu />
      </div>
    </header>
  )
}

/**
 * The diagrams above the open one, when it was reached through a block: each is a way back, and
 * lands on the block that opened the next. Nothing is shown when the open diagram is the top of its own way.
 */
function Trail() {
  const trail = useDiagrams((state) => state.trail)
  if (trail.length === 0) return null

  return (
    <nav className="topbar__trail" aria-label="Diagrams above this one">
      {trail.map((stop) => (
        <span key={stop.diagram} className="topbar__stop">
          <button type="button" className="topbar__crumb" title={`Back to "${stop.name}"`} onClick={() => void useDiagrams.getState().back(stop.diagram)}>
            {stop.name}
          </button>
          <span className="topbar__crumb-arrow" aria-hidden="true">
            ›
          </span>
        </span>
      ))}
    </nav>
  )
}

/** The mark of the app: the same drawing as the icon of the browser's tab, `public/favicon.svg`. */
function Logo() {
  return <img className="topbar__logo" src={`${import.meta.env.BASE_URL}favicon.svg`} width="22" height="22" alt="" />
}
