import { linkedDiagrams } from '../io/diagramLinks.ts'
import type { DiagramSummary, Saved } from '../io/storage.ts'

/**
 * The diagrams offered for a comparison with the open one. The ones above and inside it are left out, named views
 * included: they draw another level of the same design, so every block would count as a difference. The one already
 * marked on the canvas stays, so its banner can lead back to it. Offers every other diagram when nothing saved can be read.
 */
export function comparableDiagrams(listing: readonly DiagramSummary[], saved: Saved | undefined, openId: string, markedId?: string): DiagramSummary[] {
  const contains = (outer: string, inner: string) => saved !== undefined && linkedDiagrams(saved, outer).some((diagram) => diagram.id === inner)
  return listing.filter(({ id }) => id !== openId && (id === markedId || (!contains(openId, id) && !contains(id, openId))))
}
