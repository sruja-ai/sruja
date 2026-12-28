import type { Frame } from '../model/playback.ts'
import type { Model } from '../model/types.ts'

/** On narrow screens, give a single exchange the width of the player.
 * Keep the edge direction (including replies) and leave the original layout intact. */
export function phoneExchange(model: Model, frame: Frame): Model {
  if (frame.travelling.length !== 1 || frame.whole) return model
  const edge = model.edges.find(item => item.id === frame.travelling[0]?.edge)
  if (!edge || edge.from === edge.to) return model
  const nodes = model.nodes.filter(node => node.id === edge.from || node.id === edge.to)
  if (nodes.length !== 2 || nodes.some(node => node.type === 'group')) return model
  return {
    ...model,
    nodes: nodes.map(node => ({ ...node, parent: undefined })),
    edges: [edge],
    layout: {
      [edge.from]: { x: 0, y: 0, w: 230, h: 84 },
      [edge.to]: { x: 0, y: 164, w: 230, h: 84 },
    },
  }
}
