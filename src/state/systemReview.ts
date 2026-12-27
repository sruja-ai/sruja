import { reviewCounts } from '../io/reviewCounts.ts'
import { reviewOf } from '../io/systemMap.ts'
import { useMemo } from 'react'
import { systemReviewOf } from '../io/systemReview.ts'
import type { SystemReview } from '../io/systemReview.ts'
import { diagramsWithLive, keptSaved } from './diagrams.ts'
import { useDiagram } from './store.ts'
import { useDiagrams } from './diagrams.ts'
import { usePacksReady } from './packsReady.ts'

/** What the review shows while it looks at nothing beyond one diagram. */
const NO_SYSTEM_REVIEW: SystemReview = { children: [], diagrams: [], total: 0, counts: reviewCounts([]), own: new Map(), subtree: new Map() }

/**
 * The whole-system review of the diagram on screen, as a view that follows what is kept and what is
 * edited. The diagram on screen is read on its edits (so a question put aside is gone before the
 * save); the others, on what was last kept. The lists are built only while they are looked at
 * (`enabled`): the rest of the page reads its counts without asking for them.
 */
export function useSystemReview(enabled: boolean): SystemReview {
  const listing = useDiagrams((state) => state.listing)
  const openId = useDiagrams((state) => state.id)
  const openName = useDiagrams((state) => state.name)
  const model = useDiagram((state) => state.model)
  // A kept diagram that lists a bundled pack may have been read before the pack arrived; when the
  // registry has everything, the review is read again, and the counts say what the pack asks — on
  // the same signal every other counting surface reads.
  const packsReady = usePacksReady()
  return useMemo(() => {
    if (!enabled) return NO_SYSTEM_REVIEW
    void packsReady
    const kept = keptSaved(listing).diagrams
    return systemReviewOf(diagramsWithLive(openId, model, kept, openName), openId === '' ? null : openId, openId || undefined)
  }, [enabled, listing, openId, openName, model, packsReady])

}

export function useDiagramCounts() {
  return useDiagram(state => reviewOf(state.model, state.packs).counts)
}
