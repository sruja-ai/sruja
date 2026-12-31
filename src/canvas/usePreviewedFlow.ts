import { useMemo } from 'react'
import type { Model } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import { useProposalPreview } from '../state/proposalPreview.ts'
import { showMarks } from '../state/reviewMarks.ts'
import { useUi } from '../state/ui.ts'
import type { DrawnFlow } from './toFlow.ts'

/**
 * The drawing as the canvas shows it: with a checked proposal's ghosts beside it while one is previewed, else as
 * drawn. The words on the connections are gathered again from the connections shown, since a ghost may have moved one.
 */
export function usePreviewedFlow(drawn: DrawnFlow, model: Model, packs: readonly PackManifest[]): DrawnFlow {
  const preview = useProposalPreview(state => state.drawing)
  const selected = useUi(state => state.selected)
  const marked = useUi(showMarks)
  const { nodes, edges, words } = drawn
  return useMemo(
    () => preview?.draw({ nodes, edges, words }, model, packs, selected, marked) ?? { nodes, edges, words },
    [preview, nodes, edges, words, model, packs, selected, marked],
  )
}
