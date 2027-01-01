import { useMemo, useState } from 'react'
import { svgOf } from '../io/exports.ts'
import { coloursOf } from '../io/exportFile.ts'
import { downloadDiagram } from '../io/importExport.ts'
import type { PlanBundle } from '../io/planBundle.ts'
import { packsOfModel } from '../packs/appRegistry.ts'

export function PlanDrawings({ bundle }: { bundle: PlanBundle }) {
  const [side, setSide] = useState<'current' | 'target'>('current')
  const [zoom, setZoom] = useState(1)
  const { model, name } = bundle[side]
  const src = useMemo(() => {
    const svg = svgOf(model, packsOfModel(model), { look: 'light', scale: 1 }, coloursOf('light'))
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
  }, [model])
  return <section className="target-picker" aria-label="Plan diagrams">
    <div className="target-tools plan-controls">
      {(['current', 'target'] as const).map(key =>
        <button key={key} type="button" className={side === key ? 'button button--primary' : 'button'}
          aria-pressed={side === key} onClick={() => { setSide(key); setZoom(1) }}>{key === 'current' ? 'Current' : 'Target'}</button>)}
      <button className="button" type="button" disabled={zoom === 1} onClick={() => setZoom(zoom / 2)}>Zoom out</button>
      <button className="button" type="button" disabled={zoom === 8} onClick={() => setZoom(zoom * 2)}>Zoom in</button>
    </div>
    <div className="plan-artwork" tabIndex={0} role="region" aria-label={name}>
      <img src={src} alt={name + ' · ' + side + ' diagram'} style={{ width: zoom * 100 + '%' }} />
    </div>
    <div className="target-tools">
      <span>{name} · {model.nodes.length} blocks · {model.edges.length} connections</span>
      <button className="button" type="button" onClick={() => downloadDiagram(model, name)}>Download diagram</button>
    </div>
  </section>
}
