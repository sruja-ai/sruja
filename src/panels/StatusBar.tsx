import { useDiagramCounts } from '../state/systemReview.ts'
import { questionWords, blockerWords } from '../io/reviewCounts.ts'
import { useEffect, useMemo, useRef } from 'react'
import type { MouseEvent } from 'react'
import { counted } from '../model/notes.ts'
import { overlappingIds } from '../model/overlaps.ts'
import { useCompactReviewWindow } from '../state/layout.ts'
import { useOverlaps } from '../state/overlaps.ts'
import { useDiagram } from '../state/store.ts'
import { useSystemReview } from '../state/systemReview.ts'
import { useUi } from '../state/ui.ts'
import type { UiState } from '../state/ui.ts'

/** Whether the side panel, where it is on show, is showing the review. */
const showsReview = (state: Pick<UiState, 'panelOpen' | 'tab'>): boolean => state.panelOpen && state.tab === 'review'

/**
 * The line under the canvas shows diagram counts and editing status. While the review is not on show, its count of questions is the way to the review from here.
 */
export function StatusBar() {
  const model = useDiagram((state) => state.model)
  const packs = useDiagram((state) => state.packs)
  const counts = useDiagramCounts()
  const { questions } = counts
  // What the whole system asks, read from the same walk the review reads: a diagram's rules are
  // asked once, wherever the count is looked at. Said beside the diagram's own only where it is
  // not the same number again.
  const system = useSystemReview(true)
  const inSystem = system.diagrams.length > 0 && system.total !== questions ? system.total : null
  const systemWords = inSystem === null ? null : questionWords(system.counts) + ' in system'
  const otherInSystem = inSystem !== null ? Math.max(0, inSystem - questions) : 0
  const labelledSystemWords = otherInSystem > 0 ? `${count(otherInSystem, 'question')} in other diagrams` : systemWords
  const selected = useUi((state) => state.selected.nodes.length + state.selected.edges.length)
  const overlaps = useOverlaps()
  const overlapped = useMemo(() => overlappingIds(overlaps), [overlaps])
  // A note is not a block, and is counted apart.
  const tally = useMemo(() => counted(model.nodes), [model.nodes])
  const previewing = useUi((state) => state.previewLock)
  const legendShown = useUi((state) => state.legendShown)
  const reviewShowing = useUi(showsReview)
  const compactReview = useCompactReviewWindow()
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
    ui.setReviewScope('diagram')
    ui.showReview()
    // Where the review is on show already, nothing opens for the effect above to see, so the focus is taken now. Nothing
    // is left waiting: it would take the focus at the next opening by hand.
    if (showing) {
      if (byKeys) document.getElementById('tab-review')?.focus()
      return
    }
    focusReview.current = byKeys
  }

  const said = questionWords(counts)
  // The review covers the diagram on a phone, so the way to it says what a press does instead of only counting.
  const labelled = compactReview && questions > 0 && !reviewShowing
  const toQuestions = (
    <button
      type="button"
      id="review-trigger"
      className={labelled ? 'button' : questions > 0 ? 'statusbar__count statusbar__questions' : 'statusbar__count'}
      title={counts.proven + counts.unverified ? said + " · CI blockers · " + blockerWords(counts) : "The questions the review asks. Click to see them."}
      onClick={toReview}
    >
      {labelled ? `See ${said}` : said}
    </button>
  )

  return (
    <footer className={labelled ? 'statusbar statusbar--labelled' : 'statusbar'} role="group" aria-label="Status">
      <span className="statusbar__side">
        <span className="statusbar__counts">
          <span className="statusbar__totals">
            <span className="statusbar__size">
              {count(tally.blocks, 'block')}
              {tally.notes > 0 && ` · ${count(tally.notes, 'note')}`} · {count(model.edges.length, 'connection')}
            </span>
            {labelled && labelledSystemWords && (
              <span className="statusbar__system" title={`${questionWords(system.counts)} in the whole system (${said} in this diagram).`}>
                <span className="statusbar__size">{' · '}</span>
                {labelledSystemWords}
              </span>
            )}
          </span>
          {/* Keep one button mounted when the window changes width so keyboard focus survives rotation. */}
          {!labelled && ' · '}
          {reviewShowing ? <span className={questions > 0 ? 'statusbar__questions' : undefined}>{said}</span> : toQuestions}
          {!labelled && inSystem !== null && (
            <span className="statusbar__system" title="What the whole system asks, every diagram of it together.">
              {' · '}
              {systemWords}
            </span>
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

      {previewing && (
        <span className="statusbar__preview" role="status">
          Preview mode · Editing is paused.
        </span>
      )}

      <span className="statusbar__side statusbar__side--right">
        {others.length > 0 && (
          <span className="statusbar__packs" title={packs.map((pack) => pack.name).join(', ')}>
            {others.map((pack) => pack.name).join(' · ')}
          </span>
        )}
        <button type="button" id="status-help" className="statusbar__link" aria-haspopup="dialog" title="Help and shortcuts (?)"
          onClick={event => useUi.getState().setMorePage('shortcuts', event.currentTarget.id)}>Help</button>
        {/* Beside the labelled button it would need a third row, and the canvas would shrink with each press on a block. */}
        {selected > 0 && !labelled && <span className="statusbar__selection">{count(selected, 'selected', 'selected')}</span>}
        {/* The key to the diagram, on the canvas while it is on, and in a presentation too. The key points back
            here when it is put away, so the button keeps its id for the focus to return to. */}
        <button
          type="button"
          id="legend-trigger"
          aria-controls={legendShown ? 'legend' : undefined}
          className={legendShown ? 'statusbar__toggle is-on' : 'statusbar__toggle'}
          aria-pressed={legendShown}
          title="What each colour stands for, and what the two kinds of line mean"
          onClick={() => useUi.getState().setLegendShown(!legendShown)}
        >
          Legend
        </button>
      </span>
    </footer>
  )
}

/** "3 blocks", "1 connection", "2 selected": the plural only where there is one. */
function count(n: number, word: string, plural = `${word}s`): string {
  return `${n} ${n === 1 ? word : plural}`
}
