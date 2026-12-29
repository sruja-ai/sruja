import { X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import type { MouseEvent } from 'react'
import { useLandscapeReview } from '../state/layout.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { WALKTHROUGH_STAGES, useWalkthrough } from '../state/walkthrough.ts'
import { IconButton } from './IconButton.tsx'
import { tipsFor } from './tips.ts'
import { WALKTHROUGH_AWAY, WALKTHROUGH_OFFER, WALKTHROUGH_REFUSED, putTheWalkthroughAway, showWalkthroughQuestion, showWalkthroughTimeoutField, startOwnDiagramAfterWalkthrough, startWalkthrough, walkthroughConnection, walkthroughConnectionName, walkthroughStage, walkthroughStep, walkthroughWords } from './walkthrough.ts'
import './walkthrough.css'

/** Whether an activation came from the keys: a pointer's click has a count of its own, and the keys have none. Where nothing is given, the keys are assumed, as a sheet drawn plainly has no event to go by. */
const byKeys = (event?: MouseEvent<HTMLButtonElement>) => (event?.detail ?? 0) === 0

/** What the keys go back to after a dismissal from the keys: what had focus before the bar took it, or the canvas. */
function restoreFocus(back: Element | null): void {
  const target = back instanceof HTMLElement && back.isConnected ? back : document.querySelector<HTMLElement>('.app__canvas')
  target?.focus()
}

/**
 * The bar of the first review (#243), in the row of the tips above the panels and the canvas, so it covers nothing and
 * nothing covers it. On a first visit it offers the walkthrough and opens nothing until it is chosen; chosen, it says one
 * step at a time how to resolve one question of the sample, moving on as the diagram shows a step done, and it can be put
 * away at any point. While a talk is on it is not on show, and it comes back as it was afterwards.
 */
export function WalkthroughBar() {
  const landscape = useLandscapeReview()
  const hasDrawing = useDiagram(state => state.model.nodes.length > 0)
  const offered = useUi((state) => state.tips)
  const presenting = useUi((state) => state.presenting !== null)
  const at = useWalkthrough((state) => state.at)
  const quickReviewId = useWalkthrough(state => state.quickReviewId)
  const currentId = useDiagrams(state => state.id)
  const sampleRefused = useWalkthrough((state) => state.sampleRefused)
  // What had focus before the keys came into the bar, so a dismissal from the keys can send them back there.
  const backTo = useRef<Element | null>(null)
  const dismiss = (event?: MouseEvent<HTMLButtonElement>) => {
    putTheWalkthroughAway()
    if (!byKeys(event)) return
    restoreFocus(backTo.current)
    // The way back is used once: a reopened bar captures its own again.
    backTo.current = null
  }

  if (!presenting && quickReviewId !== null && currentId === quickReviewId) return <QuickReview />
  // Keep the drawing usable on a short screen. An active walkthrough or an error stays visible.
  if (presenting || (at === null && (!offered || (landscape && hasDrawing && !sampleRefused)))) return null
  return (
    // The canvas leaves Escape to what is focused inside (canvas/keyboard.ts).
    <section
      className="tips walkthrough"
      aria-label="Walkthrough of a first review"
      data-handles-escape
      onFocusCapture={(event) => {
        if (backTo.current !== null) return
        // Focus that never left the bar is not where the keys came from.
        if (event.relatedTarget !== null && event.currentTarget.contains(event.relatedTarget as Node)) return
        backTo.current = event.relatedTarget
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') dismiss()
      }}
    >
      {at === null ? <WalkthroughOffer refused={sampleRefused} dismiss={dismiss} /> : <WalkthroughStep reached={at} dismiss={dismiss} />}
    </section>
  )
}

// Read the live finding and value so Undo and changes in Properties also update the prompt.
function QuickReview() {
  const edge = useDiagram(state => state.model.edges.find(e => e.id === 'save-edit' && e.from === 'session' && e.to === 'log'))
  const missing = useDiagram(state => state.findings.some(f => f.targetId === 'save-edit' && f.ruleId === 'core-no-timeout'))
  const viewOnly = useUi(state => state.viewOnly)
  const done = !missing && Number(edge?.props.timeoutMs) > 0
  if (!edge || (!missing && !done)) return null
  return (
    <section className="tips walkthrough" aria-label="Try a change">
      <p className="walkthrough__text" role="status">
        {done
          ? 'Timeout question resolved. The session server now limits how long it waits for the edit log.'
          : 'What if the edit log stops responding? Give the session server a time limit and watch the review change.'}
      </p>
      <div className="tips__end">
        {done ? (
          <button className="button button--primary" type="button" onClick={() => void startOwnDiagramAfterWalkthrough()}>Start my own diagram</button>
        ) : viewOnly ? (
          <button className="button button--primary" type="button" onClick={() => useUi.getState().toggleViewOnly()}>Enable editing</button>
        ) : (
          <button className="button button--primary" type="button" onClick={() => useDiagram.getState().updateEdge(edge.id, { props: { timeoutMs: 1500 } })}>Set a 1.5 s timeout</button>
        )}
        <IconButton label="Close the example tip" onClick={() => useWalkthrough.getState().end()}>
          <X size={16} />
        </IconButton>
      </div>
    </section>
  )
}

/** The offer: what the walkthrough is, the way to take it, and the way to put it away for good. */
function WalkthroughOffer({ refused, dismiss }: { refused: boolean; dismiss: (event?: MouseEvent<HTMLButtonElement>) => void }) {
  // An empty canvas has "Import existing system" as its one primary button, so this one is plain there.
  const isCanvasEmpty = useDiagram((state) => state.model.nodes.length === 0)
  return (
    <>
      <p className="walkthrough__text">{refused ? WALKTHROUGH_REFUSED : WALKTHROUGH_OFFER}</p>
      <div className="tips__end">
        <button type="button" className={`button${isCanvasEmpty ? '' : ' button--primary'} walkthrough__action`} onClick={() => void startWalkthrough()}>
          Take the walkthrough
        </button>
        <button type="button" className="button" onClick={dismiss}>
          Not now
        </button>
      </div>
    </>
  )
}

/** One step of the walkthrough: what to do, the way to be shown where, and the way out. */
function WalkthroughStep({ reached, dismiss }: { reached: number; dismiss: (event?: MouseEvent<HTMLButtonElement>) => void }) {
  const model = useDiagram((state) => state.model)
  const findings = useDiagram((state) => state.findings)
  const selected = useUi((state) => state.selected)
  const tab = useUi((state) => state.tab)
  const paletteOpen = useUi((state) => state.paletteOpen)
  const viewOnly = useUi((state) => state.viewOnly)
  const openId = useDiagrams((state) => state.id)
  const sampleId = useWalkthrough((state) => state.sampleId)
  // What the diagram says is read only on the sample: another diagram on screen is not a step backwards.
  const connection = sampleId === openId ? walkthroughConnection(model) : null
  const stage = connection === null ? WALKTHROUGH_STAGES[reached]! : walkthroughStep(reached, walkthroughStage(model, selected, tab, connection))
  useEffect(() => useWalkthrough.getState().reach(stage), [stage])

  const done = stage === 'done'
  const said = done
    ? walkthroughWords('done', '', connection === null ? null : findings.length)
    : connection === null
      ? WALKTHROUGH_AWAY
      : walkthroughWords(stage, walkthroughConnectionName(model, connection), findings.length)
  const steps = WALKTHROUGH_STAGES.length - 1

  return (
    <>
      <p className="walkthrough__text" aria-live="polite">
        <span className="walkthrough__step">{done ? 'Done' : `Step ${WALKTHROUGH_STAGES.indexOf(stage) + 1} of ${steps}`}</span>
        {said}
      </p>
      {done && (
        <ul className="tips__list" aria-label="Where to go next">
          {tipsFor(paletteOpen, viewOnly).map(([name, text]) => (
            <li key={name} className="tips__item">
              <strong className="tips__name">{name}</strong> {text}
            </li>
          ))}
        </ul>
      )}
      <div className="tips__end">
        {done ? (
          <>
            <button type="button" className="button button--primary walkthrough__action" onClick={() => void startOwnDiagramAfterWalkthrough()}>
              Start my own diagram
            </button>
            <button type="button" className="button" onClick={dismiss}>
              Done
            </button>
          </>
        ) : (
          <>
            {stage === 'timeout' ? (
              <button type="button" className="button walkthrough__action" onClick={(event) => void showWalkthroughTimeoutField(byKeys(event))}>
                Show the Timeout field
              </button>
            ) : (
              <button type="button" className="button walkthrough__action" onClick={(event) => void showWalkthroughQuestion(byKeys(event))}>
                Show the question
              </button>
            )}
            <IconButton label="Put the walkthrough away" onClick={dismiss}>
              <X size={16} />
            </IconButton>
          </>
        )}
      </div>
    </>
  )
}
