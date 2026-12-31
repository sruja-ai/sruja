import { planSuggestion, type AgentSuggestion } from '../io/agentSuggestion.ts'
import { exampleProposalFor } from '../io/exampleProposal.ts'
import { assertValidPatch, handoffProposal, type ProposedChange } from '../io/proposedChange.ts'
import { handoffReplyOf } from '../io/proposedChangeRequest.ts'
import { isRecord } from '../model/guards.ts'
import type { Model } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import type { AskedTurn } from '../state/agentAsk.ts'
import { browserRevision } from './browserReview.ts'

/*
 * The pure half of "Explore alternative" on the #1125 marker: the plan each of its three sources makes, or the
 * reason it cannot. The sources are the linked agent's suggestion, the bundled proposal of the shipped example, and
 * a paste; each is checked against the drawing as it is now, and none is offered where it does not belong.
 */

/** The link's suggestion state as the planning reads it. */
export type LinkSuggestion = { suggestion: AgentSuggestion | null; base: Model | null; diagramId: string | null }

/** The Ask an entry started, as the entry knows it: the turn it sent, by the id the link gave it, and the revision its question was sent against. Null when no question was sent from that entry. */
export type AskedHere = { requestId: string; baseRevision: string } | null

/**
 * Whether the suggestion on the link came from the Ask the entry started, and the turn held now is that Ask. A suggestion
 * carries the revision its question was asked against and nothing that names its turn, so a suggestion made against another
 * revision of the drawing is not claimed; and since `cancelAsk` ends whichever turn is running, the turn held now must be
 * the very one the entry sent, by its id, or a later question sent at the same revision, as from the agent bar, would be
 * ended for it. The turn's state is not asked: the one that produced the suggestion has settled, and ending a settled turn
 * does nothing.
 */
export function ownsTurn(asked: AskedHere, turn: AskedTurn | null, suggestion: { baseRevision: string }): boolean {
  return asked !== null && turn !== null && asked.requestId === turn.requestId && asked.baseRevision === suggestion.baseRevision
}

/** Use the names on the canvas, including blocks that only exist in the proposal.
 * Keep IDs in the expandable edit details for disambiguation. */
function namedRoutes(plan: ProposedChange, source = plan.source): ProposedChange {
  const names = new Map(plan.base.nodes.map(node => [node.id, node.name]))
  for (const { target, op, value } of plan.operations) {
    if (target === 'block' && op === 'add' && isRecord(value) && typeof value.id === 'string' && typeof value.name === 'string') {
      names.set(value.id, value.name)
    }
  }
  const edges = new Map(plan.base.edges.map(edge => [edge.id, edge]))
  const items = plan.items.map((item, i) => {
    const operation = plan.operations[i]
    if (operation?.target !== 'connection') return item
    const edge = operation.op === 'remove' && typeof operation.id === 'string' ? edges.get(operation.id)
      : operation.op === 'add' && isRecord(operation.value) ? operation.value : null
    if (!edge || typeof edge.from !== 'string' || typeof edge.to !== 'string') return item
    const verb = operation.op === 'add' ? 'Add' : 'Remove'
    return { ...item, label: `${verb} ${names.get(edge.from) || edge.from} → ${names.get(edge.to) || edge.to}` }
  })
  return { ...plan, items, source }
}

/**
 * The change the linked agent suggests, planned against `live`: null when there is no suggestion, when the drawing
 * the agent read is no longer known, or when the suggestion is for another diagram than `openId`. Throws when what
 * the suggestion touches changed since the agent read it, or when the patch cannot be applied.
 */
export async function planFromLink(live: Model, link: LinkSuggestion, openId: string): Promise<ProposedChange | null> {
  if (!link.suggestion || !link.base || link.diagramId !== openId) return null
  return namedRoutes(await planSuggestion(link.suggestion, link.base, live))
}

/** The bundled proposal of the shipped "Reporting reroute" example, planned against `live` with its own revision. Throws when `live` is not that example untouched. */
export async function planFromExampleProposal(live: Model, base: Model | null): Promise<ProposedChange> {
  const proposal = await exampleProposalFor(live)
  if (proposal === null) throw new Error('This proposal was written for the Reporting reroute example. Open that example first.')
  return namedRoutes(await planSuggestion(proposal, base, live), 'Example proposal')
}

/**
 * A pasted reply as the handoff reads it, planned against `live` and validated as a complete patch before any item can be
 * accepted or applied. Validation warnings (such as a recorded step over a removed connection) still reach the review.
 */
export async function planFromPaste(live: Model, text: string, packs: readonly PackManifest[]): Promise<ProposedChange> {
  const plan = await handoffProposal(live, handoffReplyOf(text), browserRevision())
  await assertValidPatch(plan, packs)
  return namedRoutes(plan, 'Pasted proposal')
}

/** Why a proposal could not be planned or checked, in words for the person: the handoff's own, with its operation numbers counted from one. */
export function proposalProblem(reason: unknown): string {
  return reason instanceof Error
    ? reason.message.replace(/operations\[(\d+)\]/g, (_, at) => `operation ${Number(at) + 1}`)
    : 'The proposal could not be checked.'
}
