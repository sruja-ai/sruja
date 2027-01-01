import { Database, Server, Plus } from 'lucide-react'
import { useReactFlow } from '@xyflow/react'
import { isUntouchedSystem } from '../io/untouchedSystem.ts'
import { startersOf } from '../packs/resolve.ts'
import { putTheWalkthroughAway } from '../panels/walkthroughOffer.ts'
import { hasDiagramLink } from '../state/diagramLink.ts'
import { useT } from '../i18n/useT.ts'
import { useDiagrams, useDiagramsKept, useSystemsKept } from '../state/diagrams.ts'
import { dropIn } from '../state/starters.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { useWalkthrough } from '../state/walkthrough.ts'
import { centreOfView } from './focus.ts'
import './empty-canvas.css'

/** Whether the system on screen is still as it was made, so a new one would be a second just like it. */
function useUntouchedSystem(): boolean {
  const id = useDiagrams((state) => state.id)
  const name = useDiagrams((state) => state.name)
  const model = useDiagram((state) => state.model)
  const diagrams = useDiagramsKept()
  const systems = useSystemsKept()
  return !hasDiagramLink(id) && isUntouchedSystem({ id, name, model }, { diagrams, systems })
}

/** Starting a diagram of your own from the first screen puts the walkthrough's offer away for good, so its bar never stands over the first block. A refusal stays for the bar to explain, and a walkthrough running elsewhere goes on. */
function declineWalkthrough(): void {
  const walkthrough = useWalkthrough.getState()
  if (useUi.getState().tips && walkthrough.at === null && !walkthrough.sampleRefused) putTheWalkthroughAway()
}

/** Start with the person’s own system: drawing, importing, the deployment check and an example route stand first, and the rest waits under More ways to start. The Library holds the examples. */
export function EmptyCanvas() {
  const flow = useReactFlow()
  const t = useT()
  const packs = useDiagram(state => state.packs)
  const chatVisible = useUi(state => state.drawingChat === 'visible')
  const paletteOpen = useUi(state => state.paletteOpen)
  const adding = useUi(state => state.quickAdd !== null)
  const starters = startersOf(packs)
  const untouchedSystem = useUntouchedSystem()

  if (adding) return null

  const addBlock = () => {
    declineWalkthrough()
    const ui = useUi.getState()
    const placeAt = centreOfView(flow)
    ui.setQuickAdd({ ...flow.flowToScreenPosition(placeAt), fromEmptyCanvas: true, sketch: true, query: '', placeAt })
  }

  // The deployment check opens here, in the same tab, and the way back is the browser's: what is drawn is kept in the browser.
  const checkDeployment = <a className="button" href="?check=1" title={t('empty.checkHint')} aria-describedby={chatVisible ? undefined : 'deployment-hint'}>{t('empty.checkDeployment')}</a>

  return (
    <div className="canvas-empty">
      <div className="canvas-empty__content">
        <div className="canvas-empty__art" aria-hidden="true">
          <span className="canvas-empty__block"><Server size={18} /></span>
          <span className="canvas-empty__link" />
          <span className="canvas-empty__block canvas-empty__block--far"><Database size={18} /></span>
        </div>
        <h2 className="canvas-empty__title">{t('empty.title')}</h2>
        {chatVisible ? <div className="canvas-empty__actions">
          <button type="button" className="button" id="empty-add-block" onClick={addBlock} aria-haspopup="dialog">{t('empty.addBlock')}</button>
          {checkDeployment}
        </div> : <>
        <p className="canvas-empty__text">{t('empty.text')}</p>
        <div className="canvas-empty__actions">
          <button type="button" id="empty-add-block" className="button button--primary" onClick={addBlock} aria-haspopup="dialog">
            <Plus size={16} aria-hidden="true" /> {t('empty.addBlock')}
          </button>
          <button type="button" id="empty-import" className="button" onClick={() => { declineWalkthrough(); useUi.getState().setImporting(true) }} aria-haspopup="dialog">
            {t('empty.importExisting')}
          </button>
          {checkDeployment}
          <button type="button" className="button" onClick={() => useUi.getState().setLibrary(true)}>
            {t('empty.openExample')}
          </button>
        </div>
        <p className="visually-hidden canvas-empty__hint" id="deployment-hint">{t('empty.checkHint')}</p>
        <details className="canvas-empty__more">
          <summary>{t('empty.moreWays')}</summary>
          <div className="canvas-empty__options">
            <button type="button" className="button" onClick={() => { declineWalkthrough(); useUi.getState().setDescribing(true) }} aria-haspopup="dialog">
              {t('empty.describeSystem')}
            </button>
            {import.meta.env.MODE !== 'standalone' && <button type="button" className="button" onClick={() => useUi.getState().showChat('drawingChat')}>{t('empty.drawingChat')}</button>}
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
