import { PROPOSED } from '../canvas/previewDelta.ts'
import type { PreviewDelta } from '../canvas/previewDelta.ts'
import type { FindingChanges } from '../io/findingChanges.ts'
import { unresolvedLine } from '../io/decisionBindingSentences.ts'
import { allItems, openDecisionIds, type ProposedChange } from '../io/proposedChange.ts'
import { stepsOf } from '../model/flows.ts'
import { isRecord } from '../model/guards.ts'
import type { Decision, Flow, Model } from '../model/types.ts'
import { packRegistry } from '../packs/appRegistry.ts'
import type { PackManifest } from '../packs/types.ts'
import { decisionCheckOf } from '../rules/decisionCheck.ts'
import { blockName } from '../rules/decisionBindingWords.ts'
import type { Finding } from '../rules/types.ts'
import type { Selection } from '../state/uiSelection.ts'

/*
 * The proposal panel's pure helpers: which items are checked, which go together when one is declined or accepted,
 * which decisions a change addresses, which packs a draft needs that are not installed, and what the preview of a
 * change draws and leaves in the selection.
 */

/** The items the panel checks: what was accepted by hand once anything was, and until then everything not rejected and not optional. */
export function selectedItems(plan: ProposedChange, accepted: ReadonlySet<number>, rejected: ReadonlySet<number>): Set<number> {
  if (accepted.size) return new Set(accepted)
  return new Set([...allItems(plan)].filter((at) => !rejected.has(at) && !plan.items[at]?.optional))
}

/** The items declined or accepted together with the item at `index`: its whole group when it has one, or it alone. */
function groupOf(plan: ProposedChange, index: number): number[] {
  const group = plan.items[index]?.group
  if (group === undefined) return [index]
  return plan.items.flatMap((item, at) => (item.group === group ? [at] : []))
}

/** `accepted` and `rejected` after the item at `index`, with its group, is declined. Returns new sets and leaves the given ones as they were. */
export function declineGroup(accepted: Set<number>, rejected: Set<number>, plan: ProposedChange, index: number): { accepted: Set<number>; rejected: Set<number> } {
  const declined = groupOf(plan, index)
  return {
    accepted: new Set([...accepted].filter((at) => !declined.includes(at))),
    rejected: new Set([...rejected, ...declined]),
  }
}

/** `accepted` and `rejected` after the item at `index`, with its group, is accepted. Returns new sets and leaves the given ones as they were. */
export function acceptGroup(accepted: Set<number>, rejected: Set<number>, plan: ProposedChange, index: number): { accepted: Set<number>; rejected: Set<number> } {
  const taken = groupOf(plan, index)
  return {
    accepted: new Set([...accepted, ...taken]),
    rejected: new Set([...rejected].filter((at) => !taken.includes(at))),
  }
}

/** True when the plan has a group and no item of any group is selected: the reroute was declined, so what it would have settled stays. */
export function groupDeclined(plan: ProposedChange, selected: ReadonlySet<number>): boolean {
  const grouped = plan.items.flatMap((item, at) => (item.group === undefined ? [] : [at]))
  return grouped.length > 0 && grouped.every((at) => !selected.has(at))
}

/** Unresolved bound-decision checks on `draft`, rendered with the review's existing wording so removals that leave nothing to check stay visible. */
export function unresolvedDecisionLines(draft: Model, packs: readonly PackManifest[]): string[] {
  return decisionCheckOf(draft, '', packs).unresolved.map(unresolvedLine)
}

/** Each settled finding that was a violated invariant speaking for a bound decision, with that decision from the model. Excludes decisions left unresolved or violated in `draft` when provided. */
export function addressedDecisions(model: Model, changes: FindingChanges, draft?: Model, packs?: readonly PackManifest[]): { finding: Finding; decision: Decision }[] {
  const stillOpen = draft !== undefined && packs !== undefined ? openDecisionIds(draft, packs) : null
  return changes.settled.flatMap((finding) => {
    const decisionId = finding.decisionBinding?.decisionId
    if (finding.outcome !== 'violated' || decisionId === undefined || stillOpen?.has(decisionId)) return []
    const decision = model.decisions?.find((one) => one.id === decisionId)
    return decision ? [{ finding, decision }] : []
  })
}

/** What a finding or a row is about, in words: a block by its name, a connection by its label or by where it goes, and the id itself when the drawing has neither. */
export function targetTitle(model: Model, id: string): string {
  if (model.nodes.some((one) => one.id === id)) return blockName(model, id)
  const edge = model.edges.find((one) => one.id === id)
  if (!edge) return id
  return edge.label || `${blockName(model, edge.from)} → ${blockName(model, edge.to)}`
}

/** The flows of a drawing with a recorded step that travels one of the `removed` connections: a draft that takes them away cannot be checked until the step is dealt with, and the Flows tab is where it is. */
export function flowsOverRemoved(model: Model, removed: readonly string[]): Flow[] {
  return (model.flows ?? []).filter((flow) => stepsOf(model, flow).some((step) => step.edge !== undefined && removed.includes(step.edge)))
}

/** The ids of the packs a draft lists that this copy of the app cannot run, so their questions were not asked of it. */
export function leftOutPacks(draft: Model): string[] {
  return packRegistry.activeFor(draft.packs).leftOut.map((leftOut) => leftOut.id)
}

/** What could not be asked of a draft, in words: the checks on values nobody has confirmed, and the packs this copy of the app cannot run. Null when everything ran. */
export function couldNotRun(unverified: number, leftOut: readonly string[]): string | null {
  const parts = [
    ...(unverified > 0 ? [`${unverified} ${unverified === 1 ? 'check' : 'checks'} on ${unverified === 1 ? 'a value' : 'values'} nobody has confirmed`] : []),
    ...leftOut.map((id) => `the ${id} pack, which this copy of the app cannot run`),
  ]
  return parts.length > 0 ? parts.join(' and ') : null
}

/** Every id the canvas draws only while a proposal is previewed: what it would add, and the new route of each connection it retargets. */
export function ghostIds(delta: PreviewDelta | null): ReadonlySet<string> {
  return new Set(delta ? [...delta.addedNodes, ...delta.addedEdges, ...delta.retargeted.map(({ id }) => id + PROPOSED)] : [])
}

/**
 * The selection with every ghost taken out, so a highlight cannot outlive what it highlighted. A ghost cannot be
 * picked on the canvas; a row of the proposal puts its id there. A route drawn with the `::proposed` suffix goes
 * whatever the delta says, as when the store has already forgotten it. Null when nothing in the selection is a
 * ghost, so the selection is left alone.
 */
export function withoutGhosts(selected: Selection, ghosts: ReadonlySet<string>): Selection | null {
  const kept = (ids: readonly string[]) => ids.filter((id) => !ghosts.has(id) && !id.endsWith(PROPOSED))
  const nodes = kept(selected.nodes)
  const edges = kept(selected.edges)
  return nodes.length === selected.nodes.length && edges.length === selected.edges.length ? null : { nodes, edges }
}

export type RowTarget = { kind: 'nodes' | 'edges'; id: string }

/** Whether a delta has anything to draw: an empty one would lock the drawing to show nothing, so the panel draws and locks only for one with content. */
export function hasContent(delta: PreviewDelta | null): boolean {
  return delta !== null && delta.addedNodes.length + delta.removedNodes.length + delta.addedEdges.length + delta.removedEdges.length + delta.retargeted.length > 0
}

/**
 * What the row of the item at `index` marks on the canvas: the block or connection its operation names, under the
 * ghost's own id for the new route of a connection the preview retargets. Null for an operation that names nothing the
 * canvas draws: one on anything but a block or a connection, or an addition while `delta` is null, since an addition
 * is on the canvas only as a ghost of its preview, while a removal or an update is the drawing's own.
 */
export function rowTarget(plan: ProposedChange, index: number, delta: PreviewDelta | null): RowTarget | null {
  const operation = plan.operations[index]
  if (!operation || (operation.target !== 'block' && operation.target !== 'connection')) return null
  const id = typeof operation.id === 'string' ? operation.id : isRecord(operation.value) && typeof operation.value.id === 'string' ? operation.value.id : null
  if (id === null || (operation.op === 'add' && delta === null)) return null
  const retargeted = delta?.retargeted.some(({ id: retargetedId }) => retargetedId === id) ?? false
  return { kind: operation.target === 'block' ? 'nodes' : 'edges', id: retargeted ? id + PROPOSED : id }
}
