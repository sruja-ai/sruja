import { setEdgeLayout, updateEdge } from './edgeOps.ts'
import { canJoin } from './groups.ts'
import type { EdgeAnchor, EdgeLayout, Model } from './types.ts'

/**
 * Reconnects an edge to new endpoints and/or anchors in a single step.
 * Routes endpoint changes through `updateEdge` so retry evidence invalidation always applies,
 * preserves untouched anchors and distinguishes omitted (`undefined`) from explicit `null`.
 */
export function reconnectEdge(
  model: Model,
  id: string,
  target: { from: string; to: string; fromAnchor?: EdgeAnchor | null; toAnchor?: EdgeAnchor | null },
): Model {
  const edge = model.edges.find((candidate) => candidate.id === id)
  if (!edge || !canJoin(model, target.from, target.to)) return model
  const base = updateEdge(model, id, { from: target.from, to: target.to })
  const current = base.edgeLayout?.[id]
  const nextEntry: EdgeLayout = {
    ...(current?.waypoints ? { waypoints: current.waypoints } : {}),
    ...(current?.labelAt !== undefined ? { labelAt: current.labelAt } : {}),
  }
  const fromAnchor = target.fromAnchor === undefined ? current?.from : (target.fromAnchor ?? undefined)
  const toAnchor = target.toAnchor === undefined ? current?.to : (target.toAnchor ?? undefined)
  if (fromAnchor) nextEntry.from = fromAnchor
  if (toAnchor) nextEntry.to = toAnchor
  return setEdgeLayout(base, id, nextEntry)
}
