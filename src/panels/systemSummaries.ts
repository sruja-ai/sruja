/*
 * What the system switcher's menu shows of the systems kept here: one row each, with its counts.
 */

import type { StoredDiagram, SystemRecord } from '../io/storage.ts'

/** What one system holds, as the menu's row says it: the counts, and when it was last visited. */
export type SystemSummary = { id: string; name: string; diagrams: number; questions: number; lastOpened: string }

/** The systems kept here, each with its counts: sorted by name, whatever the case of its letters. */
export function systemSummaries(
  systems: Record<string, SystemRecord>,
  diagrams: readonly StoredDiagram[],
  questionsOf: (diagram: StoredDiagram) => number,
): SystemSummary[] {
  const counted = new Map<string, { diagrams: number; questions: number }>()
  for (const diagram of diagrams) {
    const at = counted.get(diagram.systemId) ?? { diagrams: 0, questions: 0 }
    at.diagrams += 1
    at.questions += questionsOf(diagram)
    counted.set(diagram.systemId, at)
  }
  return Object.values(systems)
    .map((system) => ({
      id: system.id,
      name: system.name,
      diagrams: counted.get(system.id)?.diagrams ?? 0,
      questions: counted.get(system.id)?.questions ?? 0,
      lastOpened: system.updatedAt,
    }))
    .sort((one, other) => one.name.localeCompare(other.name, undefined, { sensitivity: 'base' }) || one.name.localeCompare(other.name))
}
