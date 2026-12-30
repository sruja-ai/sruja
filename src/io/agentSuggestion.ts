import { isRecord } from '../model/guards.ts'
import type { Model } from '../model/types.ts'
import { handoffProposal, type ProposedChange } from './proposedChange.ts'

/** A change the linked agent asks the person to consider, as the link holds it. */
export type AgentSuggestion = { baseRevision: string; patch: Record<string, unknown>; reason: string; source: { file: string; line?: number } }

/** Reads the suggestion in the link's answer. Returns null when there is none or it is not whole. */
export function agentSuggestionOf(value: unknown): AgentSuggestion | null {
  if (!isRecord(value) || !isRecord(value.patch) || !isRecord(value.source)) return null
  const { baseRevision, patch, reason, source } = value
  if (typeof baseRevision !== 'string' || typeof reason !== 'string' || typeof source.file !== 'string') return null
  return { baseRevision, patch, reason, source: { file: source.file, ...(typeof source.line === 'number' ? { line: source.line } : {}) } }
}

/** Returns a block or connection as text, with the connections of a block, since removing the block removes them too. */
function contentOf(model: Model, target: unknown, id: unknown): string {
  if (target === 'connection') return JSON.stringify(model.edges.find((edge) => edge.id === id) ?? null)
  return JSON.stringify([model.nodes.find((node) => node.id === id) ?? null, model.edges.filter((edge) => edge.from === id || edge.to === id)])
}

/** Whether everything the patch touches is the same in both drawings, so newer work is never overwritten. */
function isPatchStillCurrent(base: Model, live: Model, patch: Record<string, unknown>): boolean {
  if (!Array.isArray(patch.operations)) return false
  return patch.operations.every((operation) => {
    if (!isRecord(operation)) return false
    const id = isRecord(operation.value) ? operation.value.id : operation.id
    return contentOf(base, operation.target, id) === contentOf(live, operation.target, id)
  })
}

/**
 * Builds the reviewable change for a suggestion against the drawing as it is now. `base` is the
 * drawing the agent read, or null when it is no longer known. Throws with a reason for the person
 * when something the suggestion touches has changed since, or the patch cannot be applied.
 */
export async function planSuggestion(suggestion: AgentSuggestion, base: Model | null, live: Model): Promise<ProposedChange> {
  if (base === null || (base !== live && !isPatchStillCurrent(base, live, suggestion.patch))) {
    throw new Error('You changed this part of the diagram after the agent read it. Discard this suggestion and ask the agent to look again.')
  }
  // The link has already matched the revision to `base`, and what the patch touches is the same in `live`.
  const plan = await handoffProposal(live, { baseRevision: suggestion.baseRevision, proposal: suggestion.patch }, { model: live, value: suggestion.baseRevision })
  return { ...plan, reason: suggestion.reason }
}
