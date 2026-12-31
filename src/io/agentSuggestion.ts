import { isRecord } from '../model/guards.ts'
import type { Model } from '../model/types.ts'
import { handoffProposal, type ProposedChange } from './proposedChange.ts'

/** A change the linked agent asks the person to consider, as the link holds it. */
export type AgentSuggestion = { suggestionId?: string; baseRevision: string; patch: Record<string, unknown>; reason: string; source: { file: string; line?: number } }

/** Reads the suggestion in the link's answer. Returns null when there is none or it is not whole. */
export function agentSuggestionOf(value: unknown): AgentSuggestion | null {
  if (!isRecord(value) || !isRecord(value.patch) || !isRecord(value.source)) return null
  const { suggestionId, baseRevision, patch, reason, source } = value
  if (typeof baseRevision !== 'string' || typeof reason !== 'string' || typeof source.file !== 'string') return null
  if (suggestionId !== undefined && (typeof suggestionId !== 'string' || !suggestionId)) return null
  return { suggestionId, baseRevision, patch, reason, source: { file: source.file, ...(typeof source.line === 'number' ? { line: source.line } : {}) } }
}

/** Returns a block or connection as text, with the connections of a block, since removing the block removes them too. */
function contentOf(model: Model, target: unknown, id: unknown): string {
  if (target === 'connection') return JSON.stringify(model.edges.find((edge) => edge.id === id) ?? null)
  return JSON.stringify([model.nodes.find((node) => node.id === id) ?? null, model.edges.filter((edge) => edge.from === id || edge.to === id)])
}

const ENDS = ['from', 'to'] as const

/** Both resulting block ids of an added or retargeted connection, falling back to the base edge for an endpoint the patch leaves unchanged. */
function resultingEnds(base: Model, operation: Record<string, unknown>): unknown[] {
  if (operation.target !== 'connection') return []
  if (operation.op === 'add' && isRecord(operation.value)) {
    const value = operation.value
    return ENDS.map((end) => value[end]).filter((end) => end !== undefined)
  }
  if (operation.op === 'update' && isRecord(operation.changes) && ('from' in operation.changes || 'to' in operation.changes)) {
    const existing = base.edges.find((edge) => edge.id === operation.id)
    const from = 'from' in operation.changes && operation.changes.from !== undefined ? operation.changes.from : existing?.from
    const to = 'to' in operation.changes && operation.changes.to !== undefined ? operation.changes.to : existing?.to
    return [from, to].filter((end) => end !== undefined)
  }
  return []
}

/**
 * Whether everything the patch touches is the same in both drawings, so newer work is never overwritten. A connection
 * the patch adds or retargets stands on two blocks, so both resulting endpoints must be as the agent read them too,
 * whether or not the patch names both: renaming the unchanged side of a retarget makes the suggestion stale just as
 * renaming the new target does. A block the same patch adds is in neither drawing, so it is no newer work.
 */
export function isPatchStillCurrent(base: Model, live: Model, patch: Record<string, unknown>): boolean {
  if (!Array.isArray(patch.operations)) return false
  return patch.operations.every((operation) => {
    if (!isRecord(operation)) return false
    const id = isRecord(operation.value) ? operation.value.id : operation.id
    if (contentOf(base, operation.target, id) !== contentOf(live, operation.target, id)) return false
    return resultingEnds(base, operation).every((end) => contentOf(base, 'block', end) === contentOf(live, 'block', end))
  })
}

/** Why a suggestion is not planned: what it touches is not as the agent read it. The person changed that part since, or the patch cannot be applied. */
export const SUGGESTION_STALE = 'You changed this part of the diagram after the agent read it. Discard this suggestion and ask the agent to look again.'
/** Why a suggestion is not planned: the drawing the agent read is no longer known, as after the page reloaded, which is no doing of the person's. */
export const SUGGESTION_BASE_UNKNOWN = 'The drawing the agent read is no longer known here. Ask again from the current drawing.'

/**
 * Builds the reviewable change for a suggestion against the drawing as it is now. `base` is the
 * drawing the agent read, or null when it is no longer known. Throws with a reason for the person
 * when the drawing it read is no longer known, when something the suggestion touches has changed
 * since, or when the patch cannot be applied.
 */
export async function planSuggestion(suggestion: AgentSuggestion, base: Model | null, live: Model): Promise<ProposedChange> {
  if (base === null) throw new Error(SUGGESTION_BASE_UNKNOWN)
  if (base !== live && !isPatchStillCurrent(base, live, suggestion.patch)) throw new Error(SUGGESTION_STALE)
  // The link has already matched the revision to `base`, and what the patch touches is the same in `live`.
  const plan = await handoffProposal(live, { baseRevision: suggestion.baseRevision, proposal: suggestion.patch }, { model: live, value: suggestion.baseRevision })
  return { ...plan, reason: suggestion.reason }
}
