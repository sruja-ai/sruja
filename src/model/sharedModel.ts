import { needsConfirmation, withNormalizedEvidenceKeys } from './evidence.ts'
import { withoutExternalLinks } from './externalLinks.ts'
import { withReadableResourceMatches } from './resourceMatches.ts'
import type { EvidenceRecord, Model, ModelEdge, ModelNode } from './types.ts'

/**
 * Evidence as a shared copy carries it by default: a value that is still a guess keeps only its
 * origin, so whoever opens the copy is still asked to confirm it, while the tool, the person, the
 * time and the confidence stay in the diagram they were recorded in. Anything else is left out.
 */
function sharedEvidence(evidence: EvidenceRecord | undefined): EvidenceRecord | undefined {
  if (evidence === undefined) return undefined
  const kept: EvidenceRecord = {}
  for (const [key, entry] of Object.entries(evidence)) {
    if (needsConfirmation(entry)) kept[key] = { origin: entry.origin }
  }
  return Object.keys(kept).length === 0 ? undefined : kept
}

/**
 * The model of a shared copy. Links to outside records never go, since an address can name a private
 * system. Unless evidence is asked for, it is stripped, and the saved question keys that named it are
 * brought to their stable form. The records of policy checks name people and private pages, so they are evidence too.
 */
export function sharedModel(full: Model, includeEvidence: boolean): Model {
  // A diagram that was never opened here goes as it was kept, so its saved matches are checked on the way out.
  const model = withReadableResourceMatches(withoutExternalLinks(full))
  if (includeEvidence) return model
  const { policyRecords: _dropped, ...rest } = withNormalizedEvidenceKeys(model)
  return {
    ...rest,
    nodes: model.nodes.map(sharedNode),
    edges: model.edges.map(sharedEdge),
  }
}

function sharedNode(node: ModelNode): ModelNode {
  const evidence = sharedEvidence(node.evidence)
  const { evidence: _dropped, ...rest } = node
  return evidence === undefined ? rest : { ...rest, evidence }
}

function sharedEdge(edge: ModelEdge): ModelEdge {
  const evidence = sharedEvidence(edge.evidence)
  const { evidence: _dropped, ...rest } = edge
  return evidence === undefined ? rest : { ...rest, evidence }
}
