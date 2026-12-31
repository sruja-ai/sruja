import { useMemo } from 'react'
import type { Model } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import { useProposalPreview } from '../state/proposalPreview.ts'
import { showMarks } from '../state/reviewMarks.ts'
import { useUi } from '../state/ui.ts'
import { withPreviewFlow } from './previewFlow.ts'
import type { useDrawnDiagram } from './useDrawnDiagram.ts'

type Drawn = Pick<ReturnType<typeof useDrawnDiagram>, 'nodes' | 'edges' | 'words'>

/**
 * The drawing as the canvas shows it: with a checked proposal's ghosts beside it while one is previewed, else as
 * drawn. The words on the connections are gathered again from the connections shown, since a ghost may have moved one.
 */
export function usePreviewedFlow(drawn: Drawn, model: Model, packs: readonly PackManifest[]): Drawn {
  const delta = useProposalPreview((state) => state.delta)
  const checked = useProposalPreview((state) => state.checked)
  const selected = useUi((state) => state.selected)
  const marked = useUi(showMarks)
  const preview = useMemo(
    () => (delta && checked ? withPreviewFlow(drawn.nodes, drawn.edges, delta, checked, model, packs, new Set([...selected.nodes, ...selected.edges]), marked) : null),
    [delta, checked, drawn.nodes, drawn.edges, model, packs, selected, marked],
  )
  const nodes = preview?.nodes ?? drawn.nodes
  const edges = preview?.edges ?? drawn.edges
  const words = useMemo(() => (preview ? edges.flatMap((edge) => edge.data?.route?.label ?? []) : drawn.words), [preview, edges, drawn.words])
  return { nodes, edges, words }
}
