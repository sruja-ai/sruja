import { useReactFlow } from '@xyflow/react'
import { useEffect, useState } from 'react'
import { startersOf } from '../packs/resolve.ts'
import { focusReview } from '../panels/reviewFocus.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { BUNDLED_SAMPLES, bundledExamples, openExample, type Sample } from '../state/examples.ts'
import { dropIn } from '../state/starters.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { centreOfView, fitWhole, openSample } from './focus.ts'
import './empty-canvas.css'

/** Let people try a review without changing how existing diagrams and shared links open. */
export function EmptyCanvas() {
  const flow = useReactFlow()
  const packs = useDiagram(state => state.packs)
  const paletteOpen = useUi(state => state.paletteOpen)
  const adding = useUi(state => state.quickAdd !== null)
  const starters = startersOf(packs)
  const [samples, setSamples] = useState<Sample[]>([])
  useEffect(() => {
    void bundledExamples().then(setSamples)
  }, [])

  if (adding) return null

  const tryReview = async (keyboard: boolean) => {
    const orders = samples[0]
    if (!orders) return
    const opened = await openExample(orders)
    if (opened === 'refused') return
    useUi.getState().showReview()
    if (keyboard) focusReview()
    if (opened === 'in place') requestAnimationFrame(() => fitWhole(flow))
  }

  const addBlock = () => {
    const ui = useUi.getState()
    const placeAt = centreOfView(flow)
    ui.setQuickAdd({ ...flow.flowToScreenPosition(placeAt), fromEmptyCanvas: true, query: '', placeAt })
  }

  return (
    <div className="canvas-empty">
      <div className="canvas-empty__content">
        <div className="canvas-empty__art" aria-hidden="true">
          <span className="canvas-empty__block" />
          <span className="canvas-empty__link" />
          <span className="canvas-empty__block canvas-empty__block--far" />
        </div>
        <h2 className="canvas-empty__title">Start a system diagram</h2>
        <p className="canvas-empty__text">Explore design questions in an example, or add the first block of your own system.</p>
        <div className="canvas-empty__actions">
          <button type="button" className="button button--primary" disabled={!samples.length} onClick={event => void tryReview(event.detail === 0)}>
            Try a review
          </button>
          <button type="button" id="empty-add-block" className="button" onClick={addBlock} aria-haspopup="dialog">
            Add a block
          </button>
        </div>
        <details className="canvas-empty__more">
          <summary>More ways to start</summary>
          <div className="canvas-empty__options">
            <button type="button" className="button" onClick={() => useUi.getState().setDescribing(true)}>
              Describe your system
            </button>
            <button type="button" className="button" onClick={() => void useDiagrams.getState().create()}>
              New system
            </button>
            {!paletteOpen && (
              <button type="button" className="button" onClick={() => useUi.getState().togglePalette()}>
                Show the blocks panel
              </button>
            )}
            <h3>Sample diagrams</h3>
            {BUNDLED_SAMPLES.map(sample => {
              const found = samples.find(one => one.packId === sample.packId && one.id === sample.id)
              return (
                <button
                  key={`${sample.packId}:${sample.id}`}
                  type="button"
                  className="button"
                  title={sample.description}
                  disabled={!found}
                  onClick={() => found && openSample(found, flow)}
                >
                  {sample.name}
                </button>
              )
            })}
            {starters.length > 0 && <h3>Start from a piece</h3>}
            {starters.map(starter => (
              <button key={`${starter.packId}:${starter.id}`} type="button" className="button" onClick={() => dropIn(starter, centreOfView(flow))}>
                {starter.name}
              </button>
            ))}
          </div>
        </details>
      </div>
    </div>
  )
}
