import { layersOf } from '../../model/layers.ts'
import type { Layer, ModelNode } from '../../model/types.ts'
import type { Rule } from '../../rules/types.ts'
import { isADependency } from './inside.ts'

/** Why a layer that depends on one below it is asked what it needs. */
const WHY = 'What a layer needs from below is best said as an interface it offers, and carried out in the layer below: then that layer depends on this one, and not this one on it.'

/** Where each block comes among the diagram's layers, in their own order. A block in no layer, or in one the diagram no longer has, is left out. */
function placesOf(layers: readonly Layer[], nodes: readonly ModelNode[]): ReadonlyMap<string, number> {
  return new Map(
    nodes.flatMap((node): [string, number][] => {
      const at = node.layer === undefined ? -1 : layers.findIndex((layer) => layer.id === node.layer)
      return at < 0 ? [] : [[node.id, at]]
    }),
  )
}

/** A line from a layer to one that comes after it. The upper layer has taken from below what it did not say it needed, which ties it to how the layer below is made. */
export const layerReachingBelow: Rule = {
  id: 'cd-layer-reaching-below',
  severity: 'warn',
  inside: true,
  question: 'What does this layer need from the one below it?',
  why: `This layer depends on one that comes after it. ${WHY}`,
  suggestion: 'Let the upper layer say what it needs as an interface, and put the adapter that carries it out in the lower layer, so that the line runs that way.',
  evaluate: ({ model, nodes, edges, raise }) => {
    const layers = layersOf(model)
    const placeOf = placesOf(layers, nodes)
    return edges
      .filter(isADependency)
      .flatMap((edge) => {
        const upper = placeOf.get(edge.from) ?? -1
        const lower = placeOf.get(edge.to) ?? -1
        if (upper < 0 || lower <= upper) return []
        return raise([edge], { why: `The ${layers[upper]!.name} layer depends on the ${layers[lower]!.name} layer, which comes after it. ${WHY}` })
      })
  },
}
