import { isConfirmed, isPartialSource, needsConfirmation, withNormalizedEvidenceKeys } from './evidence.ts'
import { withoutExternalLinks } from './externalLinks.ts'
import { withoutLinkedSystems } from './linkedSystems.ts'
import { withoutRequirementExcerpts } from './requirementExcerpts.ts'
import { withReadableResourceMatches } from './resourceMatches.ts'
import type { EvidenceRecord, Model, ModelEdge, ModelNode } from './types.ts'

/**
 * Evidence as a shared copy carries it by default: a value that is still a guess keeps only its
 * origin, so whoever opens the copy is still asked to confirm it, while the tool, the person, the
 * time and the confidence stay in the diagram they were recorded in. An outline, a flowchart or a
 * deployed file is still named, since without it the copy would state unknown settings as facts.
 * Anything else is left out.
 */
function sharedEvidence(evidence: EvidenceRecord | undefined): EvidenceRecord | undefined {
  if (evidence === undefined) return undefined
  const kept: EvidenceRecord = {}
  for (const [key, entry] of Object.entries(evidence)) {
    const isSource = (key === '' || key === 'type') && isPartialSource(entry.tool)
    // A confirmed guess goes as a person's own choice, so the copy does not ask about it again or say who confirmed it.
    if (isSource) kept[key] = { origin: isConfirmed(entry) ? 'human' : entry.origin, tool: entry.tool }
    else if (needsConfirmation(entry)) kept[key] = { origin: entry.origin, ...(entry.certainty && { certainty: entry.certainty }) }
  }
  return Object.keys(kept).length === 0 ? undefined : kept
}

/** Who a shared copy goes to: anyone with a link or the file, or the Workspace accounts a team link lets in. */
export type SharedWith = 'anyone' | 'workspace'

/**
 * The model of a shared copy. Links to outside records never go, since an address can name a private
 * system. Unless evidence is asked for, it is stripped, and the saved question keys that named it are
 * brought to their stable form. The records of policy checks name people and private pages, so they are evidence too.
 * The ids of linked systems go only to a Workspace, whose accounts can open those systems when they have access.
 */
export function sharedModel(full: Model, includeEvidence: boolean, readers: SharedWith = 'anyone'): Model {
  // A diagram that was never opened here goes as it was kept, so its saved matches are checked on the way out.
  const model = withReadableResourceMatches(withoutRequirementExcerpts(withoutExternalLinks(readers === 'workspace' ? full : withoutLinkedSystems(full))))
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
