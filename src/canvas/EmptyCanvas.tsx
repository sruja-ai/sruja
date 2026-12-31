import { useReactFlow } from '@xyflow/react'
import { useEffect, useState } from 'react'
import { isUntouchedSystem } from '../io/untouchedSystem.ts'
import { startersOf } from '../packs/resolve.ts'
import { focusReview } from '../panels/reviewFocus.ts'
import { putTheWalkthroughAway, startWalkthrough } from '../panels/walkthroughOffer.ts'
import { hasDiagramLink } from '../state/diagramLink.ts'
import { useT } from '../i18n/useT.ts'
import { useDiagrams, useDiagramsKept, useSystemsKept } from '../state/diagrams.ts'
import { BUNDLED_SAMPLES, bundledExamples, openExample, type Sample } from '../state/examples.ts'
import { compactReviewWindow } from '../state/layout.ts'
import { dropIn } from '../state/starters.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { useWalkthrough } from '../state/walkthrough.ts'
import { centreOfView } from './focus.ts'
import './empty-canvas.css'

/** What each bundled sample shows, short enough for one line under its button. The sample's own description is its tooltip. */
const SAMPLE_LINES: Record<string, string> = {
  'aws-orders': 'Load balancer, compute, cache and queue',
  'azure-orders': 'The same order system on Azure',
  'component-booking': 'One service in four layers',
  'gcp-data-lake': 'Sources, three zones and serving',
}

/** Whether the system on screen is still as it was made, so a new one would be a second just like it. */
function useUntouchedSystem(): boolean {
  const id = useDiagrams((state) => state.id)
  const name = useDiagrams((state) => state.name)
  const model = useDiagram((state) => state.model)
  const diagrams = useDiagramsKept()
  const systems = useSystemsKept()
  return !hasDiagramLink(id) && isUntouchedSystem({ id, name, model }, { diagrams, systems })
}

/** What the walkthrough's state is, for the first screen: whether its offer may stand here, and may be declined by starting a diagram. */
function useWalkthroughIdle(): boolean {
  const at = useWalkthrough(state => state.at)
  const sampleRefused = useWalkthrough(state => state.sampleRefused)
  // Idle: no walkthrough running elsewhere, and no refusal for the bar to explain. Neither is touched by starting a diagram.
  return at === null && !sampleRefused
}

/** Starting a diagram of your own from the first screen puts the walkthrough's offer away for good, so its bar never stands over the first block. A refusal stays for the bar to explain, and a walkthrough running elsewhere goes on. */
function declineWalkthrough(): void {
  const walkthrough = useWalkthrough.getState()
  if (useUi.getState().tips && walkthrough.at === null && !walkthrough.sampleRefused) putTheWalkthroughAway()
}

/** Let people try a review without changing how existing diagrams and shared links open. */
export function EmptyCanvas() {
  const flow = useReactFlow()
  const t = useT()
  const packs = useDiagram(state => state.packs)
  const chatVisible = useUi(state => state.drawingChat === 'visible')
  const paletteOpen = useUi(state => state.paletteOpen)
  const offered = useUi(state => state.tips)
  const walkthroughIdle = useWalkthroughIdle()
  const guided = offered && walkthroughIdle
  const adding = useUi(state => state.quickAdd !== null)
  const starters = startersOf(packs)
  const untouchedSystem = useUntouchedSystem()
  const [samples, setSamples] = useState<Sample[]>([])
  useEffect(() => {
    void bundledExamples().then(setSamples)
  }, [])

  if (adding) return null

  const tryReview = async (keyboard: boolean) => {
    const orders = samples[0]
    if (!orders) return
    // The review covers the canvas on a phone, so the diagram is shown first and the status line leads to its questions.
    const compact = compactReviewWindow()
    const { reviewMarks } = useUi.getState()
    // Set before the example opens, so its first fit already leaves room for the review.
    if (!compact) useUi.setState({ reviewMarks: true })
    const opened = await openExample(orders)
    if (opened === 'refused') {
      useUi.setState({ reviewMarks })
      return
    }
    if (compact) {
      if (keyboard) requestAnimationFrame(() => document.getElementById('review-trigger')?.focus())
      return
    }
    useUi.getState().showReview()
    if (keyboard) focusReview()
  }

  const addBlock = () => {
    declineWalkthrough()
    const ui = useUi.getState()
    const placeAt = centreOfView(flow)
    ui.setQuickAdd({ ...flow.flowToScreenPosition(placeAt), fromEmptyCanvas: true, sketch: true, query: '', placeAt })
  }

  return (
    <div className="canvas-empty">
      <div className="canvas-empty__content">
        <div className="canvas-empty__art" aria-hidden="true">
          <span className="canvas-empty__block" />
          <span className="canvas-empty__link" />
          <span className="canvas-empty__block canvas-empty__block--far" />
        </div>
        <h2 className="canvas-empty__title">{t('empty.title')}</h2>
        {chatVisible ? <div className="canvas-empty__actions">
          <button type="button" className="button" id="empty-add-block" onClick={addBlock} aria-haspopup="dialog">{t('empty.addBlock')}</button>
          <a className="button" href="?check=1" target="_blank" rel="noopener">Check architecture ↗</a>
        </div> : <>
        <p className="canvas-empty__text">{t('empty.text')}</p>
        {/* On the first screen, not behind the disclosure: someone with a system of their own should not have to look for the way in.
            The one filled button starts a drawing, as the words above it say; the sample is one quiet route beside it. */}
        <div className="canvas-empty__actions">
          <button type="button" id="empty-add-block" className="button button--primary" onClick={addBlock} aria-haspopup="dialog">
            {t('empty.addBlock')}
          </button>
          <button type="button" className="button" onClick={() => { declineWalkthrough(); useUi.getState().setDescribing(true) }} aria-haspopup="dialog">
            {t('empty.describeSystem')}
          </button>
          <button type="button" id="empty-import" className="button" onClick={() => { declineWalkthrough(); useUi.getState().setImporting(true) }} aria-haspopup="dialog">
            {t('empty.importExisting')}
          </button>
          {import.meta.env.MODE !== 'standalone' && <button type="button" className="button" onClick={() => useUi.setState({ drawingChat: 'visible' })}>Draw with Sruja</button>}
          <a className="button" href="?check=1" target="_blank" rel="noopener">Check architecture ↗</a>
        </div>
        {/* The offer of a first review stands here, once: guided while it may be taken, and beside it the same sample unguided.
            The bar above the canvas carries the offer only over a sample, when asked for from More, or when the sample could not
            be opened (panels/WalkthroughBar.tsx). */}
        <div className="canvas-empty__sample-route">
          <p className="canvas-empty__sample-caption">{t(guided ? 'walkthrough.offer' : 'walkthrough.sampleOnly')}</p>
          <div className="canvas-empty__sample-actions">
            {guided && (
              <button type="button" className="button" onClick={() => void startWalkthrough()}>
                {t('walkthrough.take')}
              </button>
            )}
            <button type="button" className="button" disabled={!samples.length} onClick={event => void tryReview(event.detail === 0)}>
              {t('empty.tryReview')}
            </button>
          </div>
        </div>
        <details className="canvas-empty__more">
          <summary>{t('empty.moreWays')}</summary>
          <div className="canvas-empty__options">
            {!untouchedSystem && (
              <button type="button" className="button" onClick={() => void useDiagrams.getState().create()}>
                {t('empty.newSystem')}
              </button>
            )}
            {!paletteOpen && (
              <button type="button" className="button" onClick={() => useUi.getState().togglePalette()}>
                {t('empty.showDiagrams')}
              </button>
            )}
            <h3>{t('empty.sampleDiagrams')}</h3>
            <a className="button" href="https://sruja.ai/examples/" target="_blank" rel="noopener noreferrer">
              {t('empty.guidedExamples')}
            </a>
            {BUNDLED_SAMPLES.map(sample => {
              const found = samples.find(one => one.packId === sample.packId && one.id === sample.id)
              const lineId = `empty-sample-${sample.id}`
              return (
                <div key={`${sample.packId}:${sample.id}`} className="canvas-empty__sample">
                  <button
                    type="button"
                    className="button"
                    title={sample.description}
                    aria-describedby={lineId}
                    disabled={!found}
                    onClick={() => found && void openExample(found)}
                  >
                    {sample.name}
                  </button>
                  <p id={lineId} className="canvas-empty__sample-line">
                    {SAMPLE_LINES[sample.id] ?? sample.description}
                  </p>
                </div>
              )
            })}
            {starters.length > 0 && <h3>{t('empty.startFromPiece')}</h3>}
            {starters.map(starter => (
              <button key={`${starter.packId}:${starter.id}`} type="button" className="button" onClick={() => dropIn(starter, centreOfView(flow))}>
                {starter.name}
              </button>
            ))}
          </div>
        </details>
        </>}
      </div>
    </div>
  )
}
