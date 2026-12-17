import { useEffect } from 'react'
import type { Model } from '../model/types.ts'
import { useUi } from '../state/ui.ts'

/** Keeps the selection to what still exists: a block or connection can disappear while selected. */
export function useSelectionPrune(model: Model): void {
  // A block or connection can disappear while selected (it was removed, or a diagram was loaded).
  // Keep the selection to what still exists.
  useEffect(() => {
    const { selected, select } = useUi.getState()
    const blockIds = new Set(model.nodes.map((node) => node.id))
    const linkIds = new Set(model.edges.map((edge) => edge.id))
    const nodesLeft = selected.nodes.filter((id) => blockIds.has(id))
    const edgesLeft = selected.edges.filter((id) => linkIds.has(id))
    if (nodesLeft.length !== selected.nodes.length || edgesLeft.length !== selected.edges.length) {
      select({ nodes: nodesLeft, edges: edgesLeft }, { keepTab: true })
    }
  }, [model])
}
