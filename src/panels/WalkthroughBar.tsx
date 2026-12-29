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
import { putTheWalkthroughAway, showWalkthroughQuestion, showWalkthroughTimeoutField, startOwnDiagramAfterWalkthrough, startWalkthrough, walkthroughConnection, walkthroughConnectionName, walkthroughStage, walkthroughStep, walkthroughWords } from './walkthrough.ts'
import { useT } from '../i18n/useT.ts'
import type { Translate } from '../i18n/catalog.ts'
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
  // The sample, told by the id of the diagram opened as one: the person's own diagram is never read for names.
  const openId = useDiagrams(state => state.id)
  const openedSample = useWalkthrough(state => state.openedSample)
  const overSample = openedSample !== null && openedSample === openId
  const offered = useUi((state) => state.tips)
  const presenting = useUi((state) => state.presenting !== null)
  const at = useWalkthrough((state) => state.at)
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

  // Keep the drawing usable on a short screen. An active walkthrough or an error stays visible.
  if (presenting) return null
  if (at === null) {
    // An empty canvas: the first screen carries the offer, so the bar says only when the sample could not be opened.
    if (!hasDrawing && !sampleRefused) return null
    // A drawing: the offer over the sample, or where it was asked for from More, or after a refusal; put away for good once;
    // and off a short touch screen unless it says an error.
    if (hasDrawing && (!offered || (landscape && !sampleRefused) || !(overSample || askedFor || sampleRefused))) return null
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
      {at === null ? <WalkthroughOffer refused={sampleRefused} canvasEmpty={!hasDrawing} dismiss={dismiss} t={t} /> : <WalkthroughStep reached={at} dismiss={dismiss} t={t} />}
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

/** One step of the walkthrough: what to do, the way to be shown where, and the way out. */
function WalkthroughStep({ reached, dismiss, t }: { reached: number; dismiss: (event?: MouseEvent<HTMLButtonElement>) => void; t: Translate }) {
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
    ? walkthroughWords(t, 'done', '', connection === null ? null : findings.length)
    : connection === null
      ? t('walkthrough.away')
      : walkthroughWords(t, stage, walkthroughConnectionName(model, connection), findings.length)
  const steps = WALKTHROUGH_STAGES.length - 1

  return (
    <>
      <p className="walkthrough__text" aria-live="polite">
        <span className="walkthrough__step">{done ? t('walkthrough.done') : t('walkthrough.step', { step: WALKTHROUGH_STAGES.indexOf(stage) + 1, total: steps })}</span>
        {said}
      </p>
      {done && (
        <ul className="tips__list" aria-label={t('walkthrough.whereNext')}>
          {tipsFor(t, paletteOpen, viewOnly).map(([name, text]) => (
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
              {t('walkthrough.startOwn')}
            </button>
            <button type="button" className="button" onClick={dismiss}>
              {t('walkthrough.done')}
            </button>
          </>
        ) : (
          <>
            {stage === 'timeout' ? (
              <button type="button" className="button walkthrough__action" onClick={(event) => void showWalkthroughTimeoutField(byKeys(event))}>
                {t('walkthrough.showTimeoutField')}
              </button>
            ) : (
              <button type="button" className="button walkthrough__action" onClick={(event) => void showWalkthroughQuestion(byKeys(event))}>
                {t('walkthrough.showQuestion')}
              </button>
            )}
            <IconButton label={t('walkthrough.putAway')} onClick={dismiss}>
              <X size={16} />
            </IconButton>
          </>
        )}
      </div>
    </>
  )
}
