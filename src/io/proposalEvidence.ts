import { designQuestionKey } from '../model/retryReview.ts'
import { isRecord } from '../model/guards.ts'
import type { Evidence, Model, ModelEdge, ModelNode } from '../model/types.ts'

/*
 * What an agent proposes is a guess until a person confirms it, however it is worded: at the
 * boundary where a proposal enters the review, every value it changed from the file is marked as
 * generated, and any evidence it claims for itself is dropped. A value it left exactly as the file
 * has it keeps the file's own evidence.
 */

type Marker = (id: string, key: string) => Evidence
const GENERATED: Evidence = { origin: 'generated', tool: 'agent proposal' }

/** The fields of a block that are not its properties: a change to one is a change to the block itself. */
const BLOCK_LEVEL = ['name', 'type', 'notes', 'parent', 'layer', 'locked', 'opens', 'standIn', 'about'] as const

/** The same for a connection. */
const CONNECTION_LEVEL = ['from', 'to', 'line', 'label'] as const

/** Whether two read values are the same, whatever order an object's keys were written in. */
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    return a.every((one, at) => same(one, b[at]))
  }
  if (isRecord(a) && isRecord(b)) {
    const keys = Object.keys(a)
    return keys.length === Object.keys(b).length && keys.every((key) => key in b && same(a[key], b[key]))
  }
  return false
}

/**
 * One proposed block or connection, with the evidence the review should read. A new one is marked
 * as a whole; one that stands in the file keeps the file's evidence for what did not change, and
 * gets a generated mark for each property that did.
 */
function markedElement(base: ModelNode | ModelEdge | undefined, proposed: Record<string, unknown>, level: readonly string[], marker: Marker): Record<string, unknown> {
  const next = { ...proposed }
  // Whatever evidence the proposal carries is the agent's own word about itself, and is not kept.
  delete next.evidence
  const id = String(proposed.id)
  if (base === undefined) return { ...next, evidence: { '': marker(id, '') } }

  const props = isRecord(proposed.props) ? proposed.props : {}
  const evidence: Record<string, Evidence> = {}
  let question = 1
  for (const [key, entry] of Object.entries(base.evidence ?? {})) {
    if (designQuestionKey(key) && entry.certainty) {
      // Keep a question separate from a proposed property with the same key. The property
      // still needs its own generated marker, even when the question was already resolved.
      if (Object.hasOwn(props, key)) {
        while (base.evidence?.['@question/' + question] || Object.hasOwn(props, '@question/' + question)) question++
        evidence['@question/' + question++] = entry
      } else evidence[key] = entry
    } else if (key === '') {
      // The block or connection itself: kept while nothing about its shape changed.
      if (level.every((field) => same(base[field as keyof typeof base], proposed[field]))) evidence[key] = entry
    } else if (props[key] !== undefined && same(base.props[key], props[key])) {
      evidence[key] = entry
    }
  }
  for (const key of new Set([...Object.keys(base.props), ...Object.keys(props)])) {
    // A property taken away is not a guess to confirm: it is gone.
    if (props[key] === undefined) continue
    if (!same(base.props[key], props[key])) evidence[key] = marker(id, key)
  }
  // A proposal can change a retry count, but cannot replace the author's investigation.
  const previous = base.evidence?.retries
  if ('from' in base && previous?.certainty) {
    const changed = !same(base.props.retries, props.retries) || base.from !== proposed.from || base.to !== proposed.to
    evidence.retries = changed ? {
      ...marker(id, 'retries'), certainty: props.retries == null ? 'unknown' : 'assumed',
      ...(previous.reviewHistory && { reviewHistory: previous.reviewHistory }),
    } : previous
  }
  if (level.some((field) => !same(base[field as keyof typeof base], proposed[field]))) evidence[''] = marker(id, '')
  if (Object.keys(evidence).length > 0) next.evidence = evidence
  return next
}

/**
 * A proposal as the review should read it: the agent's changes marked as generated, and the file's
 * evidence kept for everything the agent left alone.
 */
export function markProposalEvidence(base: Model, proposal: Record<string, unknown>, marker: Marker = () => GENERATED): Record<string, unknown> {
  const baseNodes = new Map(base.nodes.map((node) => [node.id, node]))
  const baseEdges = new Map(base.edges.map((edge) => [edge.id, edge]))
  // A malformed list is left as it is, for the schema to refuse in its own words, rather than
  // quietly read as an empty one.
  const marked = (list: unknown, baseById: Map<string, ModelNode | ModelEdge>, level: readonly string[]): unknown =>
    Array.isArray(list)
      ? list.map((one) => {
          if (!isRecord(one)) return one
          const id = typeof one.id === 'string' ? one.id : undefined
          return markedElement(id === undefined ? undefined : baseById.get(id), one, level, marker)
        })
      : list
  const out = { ...proposal }
  if ('nodes' in proposal) out.nodes = marked(proposal.nodes, baseNodes, BLOCK_LEVEL)
  if ('edges' in proposal) out.edges = marked(proposal.edges, baseEdges, CONNECTION_LEVEL)
  return out
}
