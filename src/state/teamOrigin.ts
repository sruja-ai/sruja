import { pathOf } from '../io/systems.ts'
import { keptSave } from './diagrams.ts'
import { originOf } from './teamLinks.ts'
import type { Origin } from './teamLinks.ts'

/**
 * The diagram that keeps the team link of this one, and the link: the diagram itself, or the nearest one above it,
 * since only the diagram a link was opened at keeps it. Null where neither it nor any above came from a link.
 */
export function teamHolderOf(diagramId: string): { id: string; origin: Origin } | null {
  const own = originOf(diagramId)
  if (own !== null) return { id: diagramId, origin: own }
  for (const above of pathOf(diagramId, keptSave().diagrams).reverse()) {
    const origin = originOf(above.id)
    if (origin !== null) return { id: above.id, origin }
  }
  return null
}

/** The team link a diagram came from (`teamHolderOf`), or null where none. */
export function teamOriginOf(diagramId: string): Origin | null {
  return teamHolderOf(diagramId)?.origin ?? null
}
