import { useViewport } from '@xyflow/react'
import { CircleCheck, CircleDashed, CloudOff } from 'lucide-react'
import { useMemo } from 'react'
import { counted } from '../model/notes.ts'
import { toolShortcut } from '../canvas/toolKeys.ts'
import { overlappingIds } from '../model/overlaps.ts'
import { useOverlaps } from '../state/overlaps.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import type { SavedState } from '../state/ui.ts'

/**
 * The line under the canvas: how the last save went, what is in the diagram, and how it is being looked at.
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

  const others = packs.slice(1)

  return (
    <footer className="statusbar" role="group" aria-label="Status">
      <span className="statusbar__side">
        <SavedLight state={saved} />
        <span className="statusbar__counts">
          {count(tally.blocks, 'block')}
          {tally.notes > 0 && ` · ${count(tally.notes, 'note')}`} · {count(model.edges.length, 'connection')} ·{' '}
          <span className={questions > 0 ? 'statusbar__questions' : undefined}>{count(questions, 'question')}</span>
        </span>
        {overlapped.size > 0 && (
          <button
            type="button"
            className="statusbar__overlaps"
            title="They sit on top of each other, so part of them is hidden. Click to see them."
            onClick={() => {
              useUi.getState().select({ nodes: [...overlapped] }, { keepTab: true })
              useUi.getState().setTab('review')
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
          {linkFromName ? `Link from ${linkFromName}: click another block to join it. Esc gives up.` : 'Connect: click the block the link starts from.'}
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
