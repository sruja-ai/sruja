import { propertiesOf } from './connections.ts'
import { cleanEdgeLayoutEntry, reverseEdgeLayout } from './edgeLayout.ts'
import { evidenceAfterChange } from './evidence.ts'
import { canJoin } from './groups.ts'
import type { EdgeAnchor, EdgeLayout, LineStyle, Model, ModelEdge, Props } from './types.ts'

/**
 * What can be changed on a connection: which blocks it joins, how it is drawn, and its properties.
 * `line` and `label` set to null go back to having nothing stored for them.
 */
export type EdgePatch = { from?: string; to?: string; line?: LineStyle | null; label?: string | null; props?: Props; removeProps?: readonly string[] }

/** Changes a connection. Its ends are only moved to two different things that can be joined, as a block can. */
export function updateEdge(model: Model, id: string, patch: EdgePatch): Model {
  const edge = model.edges.find((candidate) => candidate.id === id)
  if (!edge) return model

  const ends = { from: patch.from ?? edge.from, to: patch.to ?? edge.to }
  const next = restyled(edge, patch)
  if (canJoin(model, ends.from, ends.to)) Object.assign(next, ends)
  const retries = next.evidence?.retries
  if (retries?.certainty === 'verified' && (next.from !== edge.from || next.to !== edge.to)) {
    const { confirmedBy: _by, confirmedAt: _at, confirmed: _confirmed, ...rest } = retries
    next.evidence = { ...next.evidence, retries: { ...rest, certainty: 'assumed' } }
  }

  if (JSON.stringify(next) === JSON.stringify(edge)) return model
  const updated: Model = { ...model, edges: model.edges.map((candidate) => (candidate === edge ? next : candidate)) }
  const currentLayout = model.edgeLayout?.[id]
  if (!currentLayout) return updated
  const fromChanged = next.from !== edge.from
  const toChanged = next.to !== edge.to
  if (!fromChanged && !toChanged) return updated
  // Reversing an edge swaps its anchors and reverses its waypoints so the drawn path stays put.
  if (next.from === edge.to && next.to === edge.from) return setEdgeLayout(updated, id, reverseEdgeLayout(currentLayout))
  // Moving one endpoint keeps the untouched endpoint's anchor and clears the moved end + waypoints.
  const preserved: EdgeLayout = {}
  if (!fromChanged && currentLayout.from) preserved.from = currentLayout.from
  if (!toChanged && currentLayout.to) preserved.to = currentLayout.to
  return setEdgeLayout(updated, id, preserved)
}

/**
 * Sets or clears manual routing (anchor sides, waypoints, and/or label position) for one connection.
 * Leaves `model.edgeLayout` omitted when every connection is auto-routed.
 */
export function setEdgeLayout(model: Model, id: string, entry: EdgeLayout | null): Model {
  const exists = model.edges.some((edge) => edge.id === id)
  const current = model.edgeLayout?.[id]
  const clean = exists ? cleanEdgeLayoutEntry(entry) : null
  if (JSON.stringify(current ?? null) === JSON.stringify(clean)) return model
  const nextLayout = { ...model.edgeLayout }
  if (clean) nextLayout[id] = clean
  else delete nextLayout[id]
  if (Object.keys(nextLayout).length === 0) {
    const { edgeLayout: _gone, ...rest } = model
    return rest
  }
  return { ...model, edgeLayout: nextLayout }
}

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

function restyled(edge: ModelEdge, patch: EdgePatch): ModelEdge {
  const next = { ...edge }
  if (patch.props || patch.removeProps) {
    const removed = patch.removeProps ?? []
    const nextProps = propertiesOf(edge.props, patch.props ?? {}, removed)
    const changed = [...new Set([...Object.keys(edge.props), ...Object.keys(nextProps)])].filter(
      (key) => !removed.includes(key) && JSON.stringify(edge.props[key]) !== JSON.stringify(nextProps[key]),
    )
    next.props = nextProps
    const evidence = evidenceAfterChange(edge.evidence, changed, removed)
    if (evidence === undefined) delete next.evidence
    else next.evidence = evidence
  }
  // The usual way of drawing, and no label, are left out of the file rather than written down.
  if (patch.line) next.line = patch.line
  else if (patch.line === null) delete next.line
  const label = patch.label?.trim()
  if (label) next.label = label
  else if (patch.label !== undefined) delete next.label
  return next
}
