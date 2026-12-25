import { pathOf } from '../io/systems.ts'
import { keptSave } from './diagrams.ts'
import { originOf } from './teamLinks.ts'
import type { Origin } from './teamLinks.ts'

/**
 * The team link a diagram came from, by itself or beneath the diagram the link was opened at: only that one keeps the
 * link. Null where neither the diagram nor any above it came from one.
 */
export function teamOriginOf(diagramId: string): Origin | null {
  const own = originOf(diagramId)
  if (own !== null) return own
  for (const above of pathOf(diagramId, keptSave().diagrams).reverse()) {
    const origin = originOf(above.id)
    if (origin !== null) return origin
  }
  return null
}
