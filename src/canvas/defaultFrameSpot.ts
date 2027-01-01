import { groupKind, isGroup } from '../model/groups.ts'
import { spaceInFrame } from '../model/overlaps.ts'
import type { Model } from '../model/types.ts'
import { keptSaved, useDiagrams } from '../state/diagrams.ts'

// Only the original, unambiguous frame of a nested drawing should attract default additions.
export function defaultFrameSpot(model: Model, size: { w: number; h: number }, from?: string) {
  const frames = model.nodes.filter((node) => !node.parent && isGroup(node) && groupKind(node) === 'generic')
  const frame = frames[0]
  if (!frame || frames.length !== 1 || (from && model.nodes.find((node) => node.id === from)?.parent !== frame.id)) return undefined
  const { id, listing } = useDiagrams.getState()
  const { diagrams } = keptSaved(listing)
  const parent = diagrams.find((diagram) => diagram.id === id)?.parent
  if (!parent) return undefined
  const owner = diagrams.find((diagram) => diagram.id === parent.diagramId)?.model.nodes.find((node) => node.id === parent.blockId)
  if (owner?.name !== frame.name) return undefined
  return spaceInFrame(model, frame.id, size)
}
