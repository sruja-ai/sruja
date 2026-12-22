import { useReactFlow } from '@xyflow/react'
import { useEffect, useState } from 'react'
import { UNTITLED_SYSTEM } from '../io/diagrams.ts'
import { UNTITLED_DIAGRAM } from '../io/storage.ts'
import { startersOf } from '../packs/resolve.ts'
import { focusReview } from '../panels/reviewFocus.ts'
import { useDiagrams, useDiagramsKept, useSystemsKept } from '../state/diagrams.ts'
import { BUNDLED_SAMPLES, bundledExamples, openExample, type Sample } from '../state/examples.ts'
import { dropIn } from '../state/starters.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { centreOfView, fitWhole, openSample } from './focus.ts'
import './empty-canvas.css'

/** What each bundled sample shows, short enough for one line under its button. The sample's own description is its tooltip. */
const SAMPLE_LINES: Record<string, string> = {
  'aws-orders': 'Load balancer, compute, cache and queue',
  'azure-orders': 'The same order system on Azure',
  'component-booking': 'One service in four layers',
  'gcp-data-lake': 'Sources, three zones and serving',
}

/** Whether the open diagram, already known to be empty, is the only one of a system nobody has named. */
function useUntouchedSystem(): boolean {
  const id = useDiagrams((state) => state.id)
  const name = useDiagrams((state) => state.name)
  const diagrams = useDiagramsKept()
  const systems = useSystemsKept()
  const systemId = diagrams.find((diagram) => diagram.id === id)?.systemId
  const system = systemId === undefined ? undefined : systems[systemId]
  // A diagram not kept yet, or kept outside any system, has only its own name to go by.
  if (system === undefined) return name === UNTITLED_DIAGRAM
  // A second blank system is numbered, "Untitled system (2)", and its root is named after it.
  const unnamed = system.name.replace(/ \(\d+\)$/, '') === UNTITLED_SYSTEM && (name === `${system.name} overview` || name === UNTITLED_DIAGRAM)
  return unnamed && !diagrams.some((diagram) => diagram.id !== id && diagram.systemId === systemId)
}

/** Let people try a review without changing how existing diagrams and shared links open. */
export function EmptyCanvas() {
  const flow = useReactFlow()
  const packs = useDiagram(state => state.packs)
  const paletteOpen = useUi(state => state.paletteOpen)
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
            {!untouchedSystem && (
              <button type="button" className="button" onClick={() => void useDiagrams.getState().create()}>
                New system
              </button>
            )}
            {!paletteOpen && (
              <button type="button" className="button" onClick={() => useUi.getState().togglePalette()}>
                Show the blocks panel
              </button>
            )}
            <h3>Sample diagrams</h3>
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
                    onClick={() => found && openSample(found, flow)}
                  >
                    {sample.name}
                  </button>
                  <p id={lineId} className="canvas-empty__sample-line">
                    {SAMPLE_LINES[sample.id] ?? sample.description}
                  </p>
                </div>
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
