import { Suspense, useMemo, useState } from 'react'
import { svgOf } from '../io/exports.ts'
import { coloursOf } from '../io/exportFile.ts'
import { downloadDiagram } from '../io/importExport.ts'
import type { PlanBundle } from '../io/planBundle.ts'
import { packsOfModel } from '../packs/appRegistry.ts'
import type { Model } from '../model/types.ts'
import type { CanvasAccount } from './useCanvasSaving.ts'
import { PlanDrawingEditor } from './PlanDrawingEditor.tsx'

import { lazyPart } from './lazyPart.ts'

const PlanCanvas = lazyPart(() => import('./PlanCanvas.tsx').then(part => ({ default: part.PlanCanvas })))

type Props = {
  bundle: Pick<PlanBundle, 'current' | 'target'>
  edit?: (side: 'current' | 'target', model: Model) => Promise<void>
  canvasAccount?: CanvasAccount
  onEditing?: (editing: boolean | 'canvas') => void
}

export function PlanDrawings({ bundle, edit, onEditing, canvasAccount }: Props) {
  const [side, setSide] = useState<'current' | 'target'>('current')
  const [canvas, setCanvas] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [draft, setDraft] = useState<Model>()
  const { model: original, name } = bundle[side]
  const model = draft ?? original
  function finish() {
    setCanvas(false)
    setDraft(undefined)
    onEditing?.(false)
  }
  const src = useMemo(() => {
    const svg = svgOf(model, packsOfModel(model), { look: 'light', scale: 1 }, coloursOf('light'))
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
  }, [model])
  return <section className="target-picker" aria-label="Plan diagrams">
    <div className="target-tools plan-controls">
      {(['current', 'target'] as const).map(key =>
        <button key={key} type="button" className={side === key ? 'button button--primary' : 'button'}
          disabled={!!draft || canvas} aria-pressed={side === key} onClick={() => { setSide(key); setZoom(1) }}>{key === 'current' ? 'Current' : 'Target'}</button>)}
      <button className="button" type="button" disabled={zoom === 1} onClick={() => setZoom(zoom / 2)}>Zoom out</button>
      <button className="button" type="button" disabled={zoom === 8} onClick={() => setZoom(zoom * 2)}>Zoom in</button>
    </div>
    <div className="plan-artwork" tabIndex={0} role="region" aria-label={name}>
      <img src={src} alt={name + ' · ' + side + ' diagram'} style={{ width: zoom * 100 + '%' }} />
    </div>
    <div className="target-tools">
      <span>{name} · {model.nodes.length} blocks · {model.edges.length} connections</span>
      {!draft && !canvas && edit && <button type="button" className="button button--primary" onClick={() => {
        onEditing?.('canvas')
        setCanvas(true)
      }}>Open canvas</button>}
      {!draft && !canvas && edit && <button className="button" type="button" onClick={() => {
        setDraft(original)
        onEditing?.(true)
      }}>Edit diagram</button>}
      <button className="button" type="button" onClick={() => downloadDiagram(model, name)}>Download diagram</button>
    </div>
    {!draft && !canvas && canvasAccount && edit && <p>Canvas edits save on this device and sync automatically to your account. Earlier statuses stay in history.</p>}
    {canvas && edit && canvasAccount && <Suspense fallback={<p role="status">Opening canvas…</p>}>
      <PlanCanvas initial={original} name={name} side={side} other={bundle[side === 'current' ? 'target' : 'current'].model}
        account={canvasAccount} leave={finish}
        renderUnavailable={notice => <>{notice}<button type="button" className="button" onClick={finish}>Back to diagrams</button></>} />
    </Suspense>}
    {draft && <PlanDrawingEditor other={bundle[side === 'current' ? 'target' : 'current'].model} model={draft} original={original} change={setDraft} cancel={finish} save={async () => {
      if (!edit) throw new Error('Editing is unavailable. Download the diagram to keep your changes.')
      await edit(side, draft)
      finish()
    }} />}
  </section>
}
