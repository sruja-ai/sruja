import type { StoredDiagram } from '../../src/io/storage.ts'
import { aboutLinks, plainAboutOf, resolvedAboutOf } from '../../src/model/about.ts'
import { flowsOf, stepsOf } from '../../src/model/flows.ts'
import type { ExternalLink, Step } from '../../src/model/types.ts'
import { webLink } from './contextArgs.ts'

type Selection = Map<string, { blocks: Set<string>; edges: Set<string>; flow?: string }>

/** Collect participants from the recorded steps, including both endpoints of each connection. */
export function flowParticipants(drawings: StoredDiagram[], home: StoredDiagram, flowId: string): Selection {
  const flow = flowsOf(home.model).find(item => item.id === flowId)!
  const edges = new Map(drawings.map(d => [d.id, new Map(d.model.edges.map(edge => [edge.id, edge]))]))
  const selected: Selection = new Map([[home.id, { blocks: new Set<string>(), edges: new Set<string>(), flow: flowId }]])
  function visit(step: Step) {
    const diagram = step.diagram ?? home.id
    const ids = selected.get(diagram) ?? { blocks: new Set<string>(), edges: new Set<string>() }
    selected.set(diagram, ids)
    for (const id of step.nodes ?? []) ids.blocks.add(id)
    for (const id of step.failedNodes ?? []) ids.blocks.add(id)
    const edge = step.edge === undefined ? undefined : edges.get(diagram)?.get(step.edge)
    if (edge) {
      ids.edges.add(edge.id)
      ids.blocks.add(edge.from)
      ids.blocks.add(edge.to)
    }
    step.parallel?.forEach(visit)
  }
  stepsOf(home.model, flow).forEach(visit)
  return selected
}

/** Emit effective metadata and one outgoing hop from explicit matches. No URL is opened. */
export function* contextLinks(drawings: StoredDiagram[], query: string, selected?: Selection) {
  let found = false
  for (const { id: diagram, systemId: system, model } of drawings) {
    const scope = selected?.get(diagram)
    if (selected && !scope) continue
    const explicit = new Set<string>()
    function* associations(target: 'diagram' | 'flow' | 'block' | 'connection', id: string, links?: ExternalLink[]) {
      for (const { url, label } of links ?? []) {
        if ((query !== 'all' && query !== url) || !webLink(url)) continue
        found = true
        if (target === 'block') explicit.add(id)
        yield { kind: 'association', system, diagram, target, id, origin: 'explicit', label, url }
      }
    }
    if (!scope) yield* associations('diagram', diagram, model.externalLinks)
    for (const flow of flowsOf(model)) {
      if (!scope || scope.flow === flow.id) yield* associations('flow', flow.id, flow.externalLinks)
    }
    for (const { id, name, externalLinks } of model.nodes) {
      if (scope && !scope.blocks.has(id)) continue
      yield* associations('block', id, externalLinks)
      const resolved = resolvedAboutOf(model, id)
      for (const { key: field, href: url, label } of aboutLinks(plainAboutOf(resolved))) {
        if ((query !== 'all' && query !== url) || !webLink(url)) continue
        const source = resolved[field]!.source
        const origin = source.kind === 'block' ? 'explicit' : 'inherited'
        if (origin === 'explicit') explicit.add(id)
        found = true
        yield { kind: 'link', system, diagram, id, name, origin, source, field, label, url }
      }
    }
    for (const { id, from, to, externalLinks } of model.edges) {
      if (!scope || scope.edges.has(id)) yield* associations('connection', id, externalLinks)
      if (from !== to && explicit.has(from)) yield { kind: 'impact', system, diagram, id, from, to, origin: 'inferred' }
    }
  }
  if (!found) yield { kind: 'warning', message: 'no-matching-links' }
}
