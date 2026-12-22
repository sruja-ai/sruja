import { shareOf } from '../io/shareRecords.ts'
import { originOf } from './teamLinks.ts'

/** How many shares are being sent now for each diagram. Their records exist only once the service has answered. */
const sending = new Map<string, number>()

/** Runs `send` and returns its result. Until it settles, `hasDiagramLink` is true for the diagram. */
export async function whileSharing<T>(diagramId: string, send: () => Promise<T>): Promise<T> {
  sending.set(diagramId, (sending.get(diagramId) ?? 0) + 1)
  try {
    return await send()
  } finally {
    const left = (sending.get(diagramId) ?? 1) - 1
    if (left > 0) sending.set(diagramId, left)
    else sending.delete(diagramId)
  }
}

/**
 * Whether the diagram has a share or a team link this browser remembers, even an expired one, or one being sent.
 * Stop sharing finds its link by the diagram's id, so a diagram with one must not be replaced.
 */
export function hasDiagramLink(diagramId: string): boolean {
  return sending.has(diagramId) || shareOf(diagramId) !== null || originOf(diagramId) !== null
}
