import { useViewport } from '@xyflow/react'
import { CircleCheck, CircleDashed, CloudOff, ExternalLink } from 'lucide-react'
import { useEffect, useMemo, useRef } from 'react'
import type { MouseEvent } from 'react'
import { counted } from '../model/notes.ts'
import { toolShortcut } from '../canvas/toolKeys.ts'
import { overlappingIds } from '../model/overlaps.ts'
import { useOverlaps } from '../state/overlaps.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import type { SavedState, UiState } from '../state/ui.ts'

/*
 * The two places outside the app worth going to from it. Both are the one repository, which holds the documentation with
 * the source: no other address on the web is written in the app.
 */
const REPOSITORY = {
  /** The README's guide to using the app. */
  documentation: 'https://github.com/sruja-ai/sruja#use-it',
  source: 'https://github.com/sruja-ai/sruja',
} as const

/** Whether the side panel, where it is on show, is showing the review. */
const showsReview = (state: Pick<UiState, 'panelOpen' | 'tab'>): boolean => state.panelOpen && state.tab === 'review'

/**
 * The line under the canvas: how the last save went, what is in the diagram, how it is being looked at, and the way to the
 * rest of the project. While the review is not on show, its count of questions is the way to the review from here.
 */
export function StatusBar() {
  const model = useDiagram((state) => state.model)
  const packs = useDiagram((state) => state.packs)
  const questions = useDiagram((state) => state.findings.length)
  const selected = useUi((state) => state.selected.nodes.length + state.selected.edges.length)
  const overlaps = useOverlaps()
  const overlapped = useMemo(() => overlappingIds(overlaps), [overlaps])
  // A note is not a block, and is counted apart.
  const tally = useMemo(() => counted(model.nodes), [model.nodes])
  const saved = useUi((state) => state.saved)
  const tool = useUi((state) => state.tool)
  const legendShown = useUi((state) => state.legendShown)
  const linkFrom = useUi((state) => state.linkFrom)
  const linkFromName = useDiagram((state) => (linkFrom === null ? null : (state.model.nodes.find((node) => node.id === linkFrom)?.name ?? linkFrom)))
  const reviewShowing = useUi(showsReview)
  // Set when the keys open the review from the line, so that the focus follows once the review is on screen.
  const focusReview = useRef(false)

  const others = packs.slice(1)

  // The review panel stands above the line and past every block on the canvas for Tab, so when the keys open it from
  // here the focus is taken to it. The panel is drawn in the same moment, and looked for after that.
  useEffect(() => {
    if (!reviewShowing || !focusReview.current) return
    focusReview.current = false
    document.getElementById('tab-review')?.focus()
  }, [reviewShowing])

  // A click has a count of the clicks behind it, and one made by the keys has none.
  const toReview = (event: MouseEvent<HTMLButtonElement>) => {
    const byKeys = event.detail === 0
    const ui = useUi.getState()
    const showing = showsReview(ui)
    ui.showReview()
    // Where the review is on show already, nothing opens for the effect above to see, so the focus is taken now. Nothing
    // is left waiting: it would take the focus at the next opening by hand.
    if (showing) {
      if (byKeys) document.getElementById('tab-review')?.focus()
      return
    }
    focusReview.current = byKeys
  }

  const said = count(questions, 'question')

  return (
    <footer className="statusbar" role="group" aria-label="Status">
      <span className="statusbar__side">
        <SavedLight state={saved} />
        <span className="statusbar__counts">
          {count(tally.blocks, 'block')}
          {tally.notes > 0 && ` · ${count(tally.notes, 'note')}`} · {count(model.edges.length, 'connection')} ·{' '}
          {/* While the review is not on show, its count is the way to it from the line. In a window too narrow for both
              panels they start put away, and nothing else on screen opens the review. */}
          {reviewShowing ? (
            <span className={questions > 0 ? 'statusbar__questions' : undefined}>{said}</span>
          ) : (
            <button
              type="button"
              className={questions > 0 ? 'statusbar__count statusbar__questions' : 'statusbar__count'}
              title="The questions the review asks. Click to see them."
              onClick={toReview}
            >
              {said}
            </button>
          )}
        </span>
        {overlapped.size > 0 && (
          <button
            type="button"
            className="statusbar__overlaps"
            title="They sit on top of each other, so part of them is hidden. Click to see them."
            onClick={(event) => {
              useUi.getState().select({ nodes: [...overlapped] }, { keepTab: true })
              toReview(event)
            }}
          >
            {count(overlapped.size, 'block')} overlap
          </button>
        )}
      </span>

      {/* With the select tool or the hand, the line has room to teach the keys: the tools have no buttons on the canvas. */}
      {(tool === 'select' || tool === 'hand') && (
        <span className="statusbar__hint statusbar__hint--quiet">
          Shift+drag selects several · Space-drag pans · {toolShortcut('connect')} to connect
        </span>
      )}

      {tool === 'connect' && (
        <span className="statusbar__hint" role="status">
          {linkFromName ? `Link from ${linkFromName}: click another block to join it, or choose one with the arrow keys and press Enter. Esc gives up.` : 'Connect: click the block the link starts from.'}
        </span>
      )}

      {tool === 'box' && (
        <span className="statusbar__hint" role="status">
          Box select: drag on empty canvas. Hold Space to pan.
        </span>
      )}

      <span className="statusbar__side statusbar__side--right">
        {others.length > 0 && (
          <span className="statusbar__packs" title={packs.map((pack) => pack.name).join(', ')}>
            {others.map((pack) => pack.name).join(' · ')}
          </span>
        )}
        {/* The rest of the project, to the left of what is about the diagram and its view. They stand here and not under More,
            whose sheet is taller than a laptop's window and keeps its last rows out of sight. */}
        <WayOut to={REPOSITORY.documentation}>Documentation</WayOut>
        <WayOut to={REPOSITORY.source} spare>
          Source code
        </WayOut>
        {selected > 0 && <span className="statusbar__selection">{count(selected, 'selected', 'selected')}</span>}
        {/* The key to the diagram, on the canvas while it is on, and in a presentation too. */}
        <button
          type="button"
          className={legendShown ? 'statusbar__toggle is-on' : 'statusbar__toggle'}
          aria-pressed={legendShown}
          title="What each colour stands for, and what the two kinds of line mean"
          onClick={() => useUi.getState().setLegendShown(!legendShown)}
        >
          Legend
        </button>
        <ZoomLevel />
      </span>
    </footer>
  )
}

function ZoomLevel() {
  const { zoom } = useViewport()
  return <span className="statusbar__zoom">{Math.round(zoom * 100)} %</span>
}

/**
 * A way out of the app. It is a link and not a word that opens a window, so the browser's own ways with a link work on it,
 * and it opens in a tab of its own: the diagram, its view and its undo steps stay as they are here. One that is spare is
 * the first to go when the line is short.
 */
function WayOut({ to, spare = false, children }: { to: string; spare?: boolean; children: string }) {
  return (
    <a className={spare ? 'statusbar__link statusbar__link--spare' : 'statusbar__link'} href={to} target="_blank" rel="noopener noreferrer">
      {children}
      <ExternalLink size={12} aria-hidden="true" />
      {/* What the arrow says, for someone who cannot see it. */}
      <span className="visually-hidden">(opens in a new tab)</span>
    </a>
  )
}

function SavedLight({ state }: { state: SavedState }) {
  if (state === 'idle') return <span className="statusbar__saved" />
  if (state === 'saving') {
    return (
      <span className="statusbar__saved">
        <CircleDashed size={12} aria-hidden="true" />
        Saving…
      </span>
    )
  }
  if (state === 'unsaved') {
    return (
      <span className="statusbar__saved is-unsaved">
        <CloudOff size={12} aria-hidden="true" />
        Not saved
      </span>
    )
  }
  return (
    <span className="statusbar__saved">
      <CircleCheck size={12} aria-hidden="true" />
      Saved
    </span>
  )
}

/** "3 blocks", "1 connection", "2 selected": the plural only where there is one. */
function count(n: number, word: string, plural = `${word}s`): string {
  return `${n} ${n === 1 ? word : plural}`
}
