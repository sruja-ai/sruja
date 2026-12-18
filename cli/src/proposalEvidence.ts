import { isRecord } from '../../src/model/guards.ts'
import type { Evidence, Model, ModelEdge, ModelNode } from '../../src/model/types.ts'

/*
 * What an agent proposes is a guess until a person confirms it, however it is worded: at the
 * boundary where a proposal enters the review, every value it changed from the file is marked as
 * generated, and any evidence it claims for itself is dropped. A value it left exactly as the file
 * has it keeps the file's own evidence.
 */

const GENERATED: Evidence = { origin: 'generated', tool: 'agent proposal' }

/** The fields of a block that are not its properties: a change to one is a change to the block itself. */
const BLOCK_LEVEL = ['name', 'type', 'notes', 'parent', 'layer', 'locked', 'opens', 'standIn', 'about'] as const

/** The same for a connection. */
const CONNECTION_LEVEL = ['from', 'to', 'line', 'label'] as const

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

/**
 * One proposed block or connection, with the evidence the review should read. A new one is marked
 * as a whole; one that stands in the file keeps the file's evidence for what did not change, and
 * gets a generated mark for each property that did.
 */
function markedElement(base: ModelNode | ModelEdge | undefined, proposed: Record<string, unknown>, level: readonly string[]): Record<string, unknown> {
  const next = { ...proposed }
  // Whatever evidence the proposal carries is the agent's own word about itself, and is not kept.
  delete next.evidence
  if (base === undefined) return { ...next, evidence: { '': GENERATED } }

  const props = isRecord(proposed.props) ? proposed.props : {}
  const evidence: Record<string, Evidence> = {}
  for (const [key, entry] of Object.entries(base.evidence ?? {})) {
    if (key === '') {
      // The block or connection itself: kept while nothing about its shape changed.
      if (level.every((field) => same(base[field as keyof typeof base], proposed[field]))) evidence[key] = entry
    } else if (props[key] !== undefined && same(base.props[key], props[key])) {
      evidence[key] = entry
    }
  }
  for (const key of new Set([...Object.keys(base.props), ...Object.keys(props)])) {
    // A property taken away is not a guess to confirm: it is gone.
    if (props[key] === undefined) continue
    if (!same(base.props[key], props[key])) evidence[key] = GENERATED
  }
  if (level.some((field) => !same(base[field as keyof typeof base], proposed[field]))) evidence[''] = GENERATED
  if (Object.keys(evidence).length > 0) next.evidence = evidence
  return next
}

/**
 * A proposal as the review should read it: the agent's changes marked as generated, and the file's
 * evidence kept for everything the agent left alone.
 */
export function markProposalEvidence(base: Model, proposal: Record<string, unknown>): Record<string, unknown> {
  const baseNodes = new Map(base.nodes.map((node) => [node.id, node]))
  const baseEdges = new Map(base.edges.map((edge) => [edge.id, edge]))
  const nodes = Array.isArray(proposal.nodes) ? proposal.nodes : []
  const edges = Array.isArray(proposal.edges) ? proposal.edges : []
  return {
    ...proposal,
    nodes: nodes.map((one) => (isRecord(one) ? markedElement(baseNodes.get(String(one.id)), one, BLOCK_LEVEL) : one)),
    edges: edges.map((one) => (isRecord(one) ? markedElement(baseEdges.get(String(one.id)), one, CONNECTION_LEVEL) : one)),
  }
}
