import type { StoredDiagram } from '../../src/io/storage.ts'
import { aboutLinks, plainAboutOf, resolvedAboutOf } from '../../src/model/about.ts'
import { flowsOf, stepsOf } from '../../src/model/flows.ts'
import type { Step } from '../../src/model/types.ts'
import { webLink } from './contextArgs.ts'

type Selection = Map<string, Set<string>>

/** Collect participants from the recorded steps, including both endpoints of each connection. */
export function flowParticipants(drawings: StoredDiagram[], home: StoredDiagram, flowId: string): Selection {
  const flow = flowsOf(home.model).find(item => item.id === flowId)!
  const edges = new Map(drawings.map(d => [d.id, new Map(d.model.edges.map(edge => [edge.id, edge]))]))
  const selected: Selection = new Map()
  function visit(step: Step) {
    const diagram = step.diagram ?? home.id
    const ids = selected.get(diagram) ?? new Set<string>()
    selected.set(diagram, ids)
    for (const id of step.nodes ?? []) ids.add(id)
    for (const id of step.failedNodes ?? []) ids.add(id)
    const edge = step.edge === undefined ? undefined : edges.get(diagram)?.get(step.edge)
    if (edge) {
      ids.add(edge.from)
      ids.add(edge.to)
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
    const explicit = new Set<string>()
    for (const { id, name } of model.nodes) {
      if (selected && !selected.get(diagram)?.has(id)) continue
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
    for (const { id, from, to } of model.edges) {
      if (from !== to && explicit.has(from)) yield { kind: 'impact', system, diagram, id, from, to, origin: 'inferred' }
    }
  }
  if (!found) yield { kind: 'warning', message: 'no-matching-links' }
}
