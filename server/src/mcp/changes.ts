import { sampleBase } from './sample.ts'
import { changeInput, validChange } from '../../../src/io/hostedDraft.ts'
import type { selected } from './diagrams.ts'
import { digest, type Grant, type Selection } from './oauth.ts'

type Diagram = NonNullable<Awaited<ReturnType<typeof selected>>>

export const changeTool = {
  name: 'propose_change',
  title: 'Propose a change for review',
  description: 'Propose edits to the selected published diagram. Read it first. Compare authorized code with selected decisions, cite sanitized source locations, flag conflicts and unknowns. Add blocks or connections and remove connections by ID. Use new IDs for additions. Return the private human review link. Never publishes or approves.',
  inputSchema: changeInput,
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
}

export function snapshotOf({ owner, link, createdAt, version, revision, diagram, delegation, related }: Selection): Selection {
  return { owner, link, createdAt, version, revision, diagram, ...(delegation && { delegation }), ...(related && { related }) }
}

export function revisionOf(grant: Grant) {
  return digest(JSON.stringify([grant.digest, snapshotOf(grant)]))
}

export function fitsSnapshot(input: unknown, diagram: Diagram, grant: Grant) {
  if (!grant.link || !grant.drafts || (grant.temporary && !sampleBase(grant)) || !validChange(input) || input.baseRevision !== revisionOf(grant)) return false
  const nodes = new Set(diagram.blocks.map(b => b.id))
  const edges = new Set(diagram.connections.map(e => e.id))
  const used = new Set([...nodes, ...edges])
  if (used.size !== diagram.blocks.length + diagram.connections.length) return false
  for (const item of [...input.addBlocks, ...input.addConnections]) {
    if (used.has(item.id)) return false
    used.add(item.id)
  }
  for (const b of input.addBlocks) nodes.add(b.id)
  return input.addConnections.every(e => nodes.has(e.from) && nodes.has(e.to))
    && input.removeConnections.every(id => edges.delete(id))
}

// Follow only the visible arrows. Labels alone cannot tell us which end depends on the other.
export function neighborhood(diagram: Diagram, focus: string) {
  if (!diagram.blocks.some(b => b.id === focus)) return null
  const direct = new Set([focus])
  for (const edge of diagram.connections) {
    if (edge.from === focus) direct.add(edge.to)
    if (edge.to === focus) direct.add(edge.from)
  }
  const connections = diagram.connections.filter(e => direct.has(e.from) || direct.has(e.to))
  const visible = new Set([focus, ...connections.flatMap(e => [e.from, e.to])])
  return {
    ...diagram, focus, blocks: diagram.blocks.filter(b => visible.has(b.id)), connections,
    scope: 'Within two connections in one selected diagram. Arrows show recorded direction only. Other systems and missing consumers are unknown. Selected decisions cover the diagram.',
  }
}
