import { placesOfLink } from '../model/externalLinks.ts'
import type { ExternalLinkPlace } from '../model/externalLinks.ts'
import { dependentsOf } from './impact.ts'
import type { MissingLink, SharedDependent } from './impact.ts'
import type { StoredDiagram } from './storage.ts'

/** A place that has the link, with the diagram it is in. */
export type LinkedPlace = ExternalLinkPlace & { diagramId: string; diagramName: string }

export type LinkImpact = {
  /** Where the link is attached. */
  linked: LinkedPlace[]
  /** What depends on the linked blocks and connections. */
  dependents: SharedDependent[]
  missing: MissingLink[]
}

/**
 * Returns where a link is attached in the system of the open diagram, and what depends on those places. The first is
 * what people wrote down; the second is read from the connections. Addresses are only compared, never fetched.
 */
export function linkImpactOf(diagrams: readonly StoredDiagram[], openId: string, url: string): LinkImpact {
  const systemId = diagrams.find((diagram) => diagram.id === openId)?.systemId
  const system = diagrams.filter((diagram) => diagram.systemId === systemId)
  const linked = system.flatMap((diagram) => placesOfLink(diagram.model, url).map((place) => ({ ...place, diagramId: diagram.id, diagramName: diagram.name })))
  const edges = new Map(system.map((diagram) => [diagram.id, new Map(diagram.model.edges.map((edge) => [edge.id, edge]))]))

  const blocks = linked.flatMap(({ diagramId, target }) => (target.kind === 'block' ? [{ diagramId, blockId: target.id }] : []))
  const connections = linked.flatMap(({ diagramId, target, name }) => {
    const edge = target.kind === 'connection' ? edges.get(diagramId)?.get(target.id) : undefined
    return edge === undefined ? [] : [{ diagramId, edge, name }]
  })
  return { linked, ...dependentsOf(system, blocks, connections) }
}
