import { openFindingProperties } from './reviewFocus.ts'
import { X } from 'lucide-react'
import { Suspense, useRef } from 'react'
import type { MouseEvent } from 'react'
import { useLandscapeReview } from '../state/layout.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { useEditingLocked, useViewOnlyChrome } from '../state/editingLock.ts'
import { useWalkthrough } from '../state/walkthrough.ts'
import { IconButton } from './IconButton.tsx'
import { putTheWalkthroughAway, startOwnDiagramAfterWalkthrough, startWalkthrough } from './walkthroughOffer.ts'
import { lazyPart } from './lazyPart.ts'
import { useT } from '../i18n/useT.ts'
import type { Translate } from '../i18n/catalog.ts'
import './walkthrough.css'

const WalkthroughStep = lazyPart(() => import('./WalkthroughStep.tsx').then(part => ({ default: part.WalkthroughStep })))

/** Whether an activation came from the keys: a pointer's click has a count of its own, and the keys have none. Where nothing is given, the keys are assumed, as a sheet drawn plainly has no event to go by. */
const byKeys = (event?: MouseEvent<HTMLButtonElement>) => (event?.detail ?? 0) === 0

/** What the keys go back to after a dismissal from the keys: what had focus before the bar took it, or the canvas. */
function restoreFocus(back: Element | null): void {
  const target = back instanceof HTMLElement && back.isConnected ? back : document.querySelector<HTMLElement>('.app__canvas')
  target?.focus()
}

/**
 * The bar of the first review (#243), in the row of the tips above the panels and the canvas, so it covers nothing and
 * nothing covers it. On an empty canvas the first screen carries the offer itself (canvas/EmptyCanvas.tsx); the bar offers
 * only over the sample, where it is one press away from the guided route, and it says when the sample could not be opened.
 * It never stands over a diagram of the person's own. Chosen, it says one step at a time how to resolve one question of the
 * sample, moving on as the diagram shows a step done, and it can be put away at any point. While a talk is on it is not on
 * show, and it comes back as it was afterwards.
 */
export function WalkthroughBar() {
  const t = useT()
  const landscape = useLandscapeReview()
  const hasDrawing = useDiagram(state => state.model.nodes.length > 0)
  // The diagram on screen: the sample is told by the id of the diagram opened as one, never by reading a diagram's names.
  const openId = useDiagrams(state => state.id)
  const openedSample = useWalkthrough(state => state.openedSample)
  const overSample = openedSample !== null && openedSample === openId
  const offered = useUi((state) => state.tips)
  const presenting = useUi((state) => state.presenting !== null)
  const at = useWalkthrough((state) => state.at)
  const quickReviewId = useWalkthrough(state => state.quickReviewId)
  const sampleRefused = useWalkthrough((state) => state.sampleRefused)
  const askedFor = useWalkthrough((state) => state.askedFor)
  // What had focus before the keys came into the bar, so a dismissal from the keys can send them back there.
  const backTo = useRef<Element | null>(null)
  const dismiss = (event?: MouseEvent<HTMLButtonElement>) => {
    putTheWalkthroughAway()
    if (!byKeys(event)) return
    restoreFocus(backTo.current)
    // The way back is used once: a reopened bar captures its own again.
    backTo.current = null
  }

  if (!presenting && quickReviewId !== null && openId === quickReviewId) return <QuickReview />
  // Keep the drawing usable on a short screen. An active walkthrough or an error stays visible.
  if (presenting) return null
  if (at === null) {
    // An empty canvas: the first screen carries the offer, so the bar says only when the sample could not be opened.
    if (!hasDrawing && !sampleRefused) return null
    // A drawing: the offer over the sample, or where it was asked for from More, or after a refusal; put away for good once.
    if (hasDrawing && (!offered || !(overSample || askedFor || sampleRefused))) return null
    // Off a short touch screen unless it says an error or was asked for by name: what was asked for is wanted, as a running step is.
    if (hasDrawing && landscape && !sampleRefused && !askedFor) return null
  }
  return (
    // The canvas leaves Escape to what is focused inside (canvas/keyboard.ts).
    <section
      className="tips walkthrough"
      aria-label={t('walkthrough.label')}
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
      {at === null ? <WalkthroughOffer refused={sampleRefused} canvasEmpty={!hasDrawing} dismiss={dismiss} t={t} /> : <Suspense fallback={null}><WalkthroughStep reached={at} dismiss={dismiss} startOwn={startOwnDiagramAfterWalkthrough} openProperties={openFindingProperties} t={t} /></Suspense>}
    </section>
  )
}

// Read the live finding and value so Undo and changes in Properties also update the prompt.
function QuickReview() {
  const edge = useDiagram(state => state.model.edges.find(e => e.id === 'save-edit' && e.from === 'session' && e.to === 'log'))
  const missing = useDiagram(state => state.findings.some(f => f.targetId === 'save-edit' && f.ruleId === 'core-no-timeout'))
  const locked = useEditingLocked()
  const viewOnly = useViewOnlyChrome()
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
        ) : locked ? null : (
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
function WalkthroughOffer({ refused, canvasEmpty, dismiss, t }: { refused: boolean; canvasEmpty: boolean; dismiss: (event?: MouseEvent<HTMLButtonElement>) => void; t: Translate }) {
  return (
    <>
      {/* A refusal is said as it arrives, since the first screen's button that was pressed is gone and the keys follow to the bar. */}
      <p className="walkthrough__text" aria-live={refused ? 'polite' : undefined}>{refused ? t('walkthrough.refused') : t('walkthrough.offer')}</p>
      <div className="tips__end">
        {/* Plain on an empty canvas, where the bar says only that the sample could not be opened and the first screen's own buttons are the primary ones. */}
        <button type="button" className={`button${canvasEmpty ? '' : ' button--primary'} walkthrough__action`} onClick={() => void startWalkthrough()}>
          {t('walkthrough.take')}
        </button>
        <button type="button" className="button" onClick={dismiss}>
          {t('walkthrough.notNow')}
        </button>
      </div>
    </>
  )
}
