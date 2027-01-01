import { takenIds, targetOf } from '../model/defaults.ts'
import { forget } from '../model/flowTargets.ts'
import type { Model } from '../model/types.ts'
import { sameValue } from './designDiff.ts'

// Comments can survive a deletion as unplaced notes. Neither a new item nor
// a selective restore may silently claim the old comment by reusing its id.
export function planIds(model: Model) {
  const ids = takenIds(model)
  for (const { target } of model.comments ?? []) {
    ids.add(target)
    ids.add(targetOf(target))
  }
  return ids
}

export function hasPlanReferences(model: Model, nodes: string[], edges: string[]) {
  const refs = planIds({ ...model, nodes: [], edges: [] })
  return [...nodes, ...edges].some(id => refs.has(id)) ||
    !sameValue(model.flows, forget(model, nodes, edges).flows)
}
