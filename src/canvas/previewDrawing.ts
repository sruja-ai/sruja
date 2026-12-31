import { createElement } from 'react'
import type { Model } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import { ProposalLegend } from '../panels/ProposalLegend.tsx'
import type { UiState } from '../state/ui.ts'
import type { PreviewDelta } from './previewDelta.ts'
import { withPreviewFlow } from './previewFlow.ts'
import type { useDrawnDiagram } from './useDrawnDiagram.ts'
import './proposalOverlay.css'

type Drawn = Pick<ReturnType<typeof useDrawnDiagram>, 'nodes' | 'edges' | 'words'>

/** The lazy review supplies the drawing and key together, before it locks the canvas. */
export function previewDrawing(delta: PreviewDelta, checked: Model) {
  return {
    delta,
    checked,
    legend: createElement(ProposalLegend, { delta }),
    draw(drawn: Drawn, model: Model, packs: readonly PackManifest[], selected: UiState['selected'], marked: boolean): Drawn {
      const ids = new Set([...selected.nodes, ...selected.edges])
      const { nodes, edges } = withPreviewFlow(drawn.nodes, drawn.edges, delta, checked, model, packs, ids, marked)
      return { nodes, edges, words: edges.flatMap(edge => edge.data?.route?.label ?? []) }
    },
  }
}

export type PreviewDrawing = ReturnType<typeof previewDrawing>
