import { useMemo, useState } from 'react'
import { svgOf } from '../io/exports.ts'
import { coloursOf } from '../io/exportFile.ts'
import { downloadDiagram } from '../io/importExport.ts'
import type { PlanBundle } from '../io/planBundle.ts'
import { packsOfModel } from '../packs/appRegistry.ts'
import type { Model } from '../model/types.ts'
import { PlanDrawingEditor } from './PlanDrawingEditor.tsx'

type Props = {
  bundle: PlanBundle
  edit?: (side: 'current' | 'target', model: Model) => Promise<void>
  onEditing?: (editing: boolean) => void
}

export function PlanDrawings({ bundle, edit, onEditing }: Props) {
  const [side, setSide] = useState<'current' | 'target'>('current')
  const [zoom, setZoom] = useState(1)
  const [draft, setDraft] = useState<Model>()
  const { model: original, name } = bundle[side]
  const model = draft ?? original
  function finish() {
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
          disabled={!!draft} aria-pressed={side === key} onClick={() => { setSide(key); setZoom(1) }}>{key === 'current' ? 'Current' : 'Target'}</button>)}
      <button className="button" type="button" disabled={zoom === 1} onClick={() => setZoom(zoom / 2)}>Zoom out</button>
      <button className="button" type="button" disabled={zoom === 8} onClick={() => setZoom(zoom * 2)}>Zoom in</button>
    </div>
    <div className="plan-artwork" tabIndex={0} role="region" aria-label={name}>
      <img src={src} alt={name + ' · ' + side + ' diagram'} style={{ width: zoom * 100 + '%' }} />
    </div>
    <div className="target-tools">
      <span>{name} · {model.nodes.length} blocks · {model.edges.length} connections</span>
      {!draft && edit && <button className="button" type="button" onClick={() => {
        setDraft(original)
        onEditing?.(true)
      }}>Edit diagram</button>}
      <button className="button" type="button" onClick={() => downloadDiagram(model, name)}>Download diagram</button>
    </div>
    {draft && <PlanDrawingEditor other={bundle[side === 'current' ? 'target' : 'current'].model} model={draft} original={original} change={setDraft} cancel={finish} save={async () => {
      if (!edit) throw new Error('Editing is unavailable. Download the diagram to keep your changes.')
      await edit(side, draft)
      finish()
    }} />}
  </section>
}
