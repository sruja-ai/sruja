import { shareOf } from '../io/shareRecords.ts'
import { originOf } from './teamLinks.ts'

/**
 * Whether this browser remembers a share or a team link for the diagram, even one that has expired.
 * Stop sharing finds its link by the diagram's id, so a diagram with one must not be replaced.
 */
export function hasDiagramLink(diagramId: string): boolean {
  return shareOf(diagramId) !== null || originOf(diagramId) !== null
}
