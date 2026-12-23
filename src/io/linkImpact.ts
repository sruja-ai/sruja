import { placesOfLink } from '../model/externalLinks.ts'
import type { ExternalLinkPlace } from '../model/externalLinks.ts'
import { dependentsOf } from './impact.ts'
import type { MissingLink, SharedDependent } from './impact.ts'
import type { StoredDiagram } from './storage.ts'

/** A place that has the link, with the diagram it is in. Diagrams of the same name are told apart by their ids. */
export type LinkedPlace = ExternalLinkPlace & { diagramId: string; diagramName: string }

export type LinkImpact = {
  /** Where the link is attached. */
  linked: LinkedPlace[]
  /** What depends on the linked blocks and connections. */
  dependents: SharedDependent[]
  missing: MissingLink[]
}

const isRepeated = (names: readonly string[], name: string): boolean => names.indexOf(name) !== names.lastIndexOf(name)

/**
 * Returns where a link is attached in the system of the open diagram, and what depends on those places. The first is
 * what people wrote down; the second is read from the connections. Addresses are only compared, never fetched.
 */
export function linkImpactOf(diagrams: readonly StoredDiagram[], openId: string, url: string): LinkImpact {
  const systemId = diagrams.find((diagram) => diagram.id === openId)?.systemId
  const system = diagrams.filter((diagram) => diagram.systemId === systemId)
  const diagramNames = system.map((diagram) => diagram.name)
  const linked = system.flatMap((diagram) => {
    const diagramName = isRepeated(diagramNames, diagram.name) ? `${diagram.name} (${diagram.id})` : diagram.name
    return placesOfLink(diagram.model, url).map((place) => ({ ...place, diagramId: diagram.id, diagramName }))
  })
  const placeNames = linked.map((place) => place.name)
  const labelOf = ({ name, diagramName }: LinkedPlace) => (isRepeated(placeNames, name) ? `${name} in ${diagramName}` : name)
  const edges = new Map(system.map((diagram) => [diagram.id, new Map(diagram.model.edges.map((edge) => [edge.id, edge]))]))

  const blocks = linked.flatMap((place) => (place.target.kind === 'block' ? [{ diagramId: place.diagramId, blockId: place.target.id, name: labelOf(place) }] : []))
  const connections = linked.flatMap((place) => {
    const { diagramId, target } = place
    const edge = target.kind === 'connection' ? edges.get(diagramId)?.get(target.id) : undefined
    return edge === undefined ? [] : [{ diagramId, edge, name: labelOf(place) }]
  })
  return { linked, ...dependentsOf(system, blocks, connections) }
}
