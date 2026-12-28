import { ViewportPortal } from '@xyflow/react'
import { useMemo } from 'react'
import { rectOf } from '../model/groups.ts'
import { bandAt, bandsOf, nodesInBands } from '../model/layers.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { BAND_NAME, bandLabels } from './bandLabels.ts'

/**
 * The bands of the diagram's layers, drawn behind everything else on the canvas. Where each band
 * goes is worked out from the blocks in its layer, so a band always holds them. Each has its name
 * at its top left, moved where that would be written over another band's name or over a block.
 *
 * While blocks are being dragged they are left out of the bands, so they can be seen leaving one
 * and landing in another. The band they would land in lights up, as a group does.
 */
export function LayerBands() {
  const model = useDiagram((state) => state.model)
  const shown = useUi((state) => state.layersShown)
  const focus = useUi((state) => state.layerFocus)
  const dragged = useUi((state) => state.dragged)

  const { bands, covered, over } = useMemo(() => {
    const moving = new Set(dragged)
    // A block riding along inside a dragged group does not change layer; the first other one decides.
    const parentOf = (id: string) => model.nodes.find((node) => node.id === id)?.parent
    const leading = dragged.find((id) => parentOf(id) === undefined || !moving.has(parentOf(id) ?? ''))
    const lead = leading === undefined ? undefined : rectOf(model, leading)
    return {
      bands: bandsOf(model, moving),
      covered: nodesInBands(model, moving).map((node) => rectOf(model, node.id)),
      over: lead ? bandAt(model, { x: lead.x + lead.w / 2, y: lead.y + lead.h / 2 }, moving)?.id : undefined,
    }
  }, [model, dragged])
  const labels = useMemo(() => bandLabels(bands, covered), [bands, covered])

  if (!shown || bands.length === 0) return null

  return (
    <ViewportPortal>
      <svg className="layer-bands" aria-hidden="true">
        {bands.map(({ layer, x, y, w, h }, at) => {
          const label = labels[at]!
          return (
            <g
              key={layer.id}
              className={['layer-band', layer.id === over && 'is-over', focus !== null && (layer.id === focus ? 'is-focus' : 'is-dimmed')]
                .filter(Boolean)
                .join(' ')}
            >
              <rect x={x} y={y} width={w} height={h} rx="16" />
              <text x={label.atEnd ? label.x + label.w : label.x} y={label.y + BAND_NAME.ascent} textAnchor={label.atEnd ? 'end' : undefined}>
                {layer.name}
              </text>
            </g>
          )
        })}
      </svg>
    </ViewportPortal>
  )
}
