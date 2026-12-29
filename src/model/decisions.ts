import type { Decision, DecisionInput, DecisionStatus, Model } from './types.ts'
import { boundDecisionIds } from './decisionBindings.ts'

/*
 * Architecture decisions (roadmap #172): one sentence — or a link to the ADR that says more — kept
 * beside the thing it was about, so the next engineer meets the reasoning where the queue is, not in
 * a document nobody opens. An existing ADR stays authoritative: the link is the record here, not a
 * copy. A later decision supersedes an earlier one, and the earlier words stand beneath it.
 */

export type { Decision, DecisionInput, DecisionStatus } from './types.ts'

const clean = (text: unknown): string | undefined => {
  if (typeof text !== 'string') return undefined
  const trimmed = text.trim()
  return trimmed === '' ? undefined : trimmed
}

/** Normalizes decisions as they come from a file: the well-shaped ones only, blanks dropped, `undefined` when none are left. */
export function cleanDecisions(raw: unknown): Decision[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const out: Decision[] = []
  for (const one of raw) {
    if (!one || typeof one !== 'object') continue
    const source = one as Record<string, unknown>
    const statement = clean(source.statement)
    const target = clean(source.target)
    const id = clean(source.id)
    if (!statement || !target || !id) continue
    const decision: Decision = {
      id,
      target,
      statement,
      status: source.status === 'superseded' ? 'superseded' : 'accepted',
    }
    const context = clean(source.context)
    const tradeoffs = clean(source.tradeoffs)
    const link = clean(source.link)
    const date = clean(source.date)
    const supersedes = clean(source.supersedes)
    if (context !== undefined) decision.context = context
    if (tradeoffs !== undefined) decision.tradeoffs = tradeoffs
    if (link !== undefined) decision.link = link
    if (date !== undefined) decision.date = date
    if (supersedes !== undefined) decision.supersedes = supersedes
    out.push(decision)
  }
  return out.length === 0 ? undefined : out
}

/** A short id that does not collide with the ones the file already carries, nor with the id of a decision a binding names for a drawing that no longer has it. */
function nextId(model: Model): string {
  const taken = new Set([...(model.decisions ?? []).map((one) => one.id), ...boundDecisionIds(model)])
  let at = 1
  while (taken.has(`d${at}`)) at++
  return `d${at}`
}

/** Records a decision on a target, after the ones already there. */
export function addDecision(model: Model, target: string, input: DecisionInput, id = nextId(model)): Model {
  const decision: Decision = { id, target, statement: input.statement.trim(), status: 'accepted' }
  if (input.context?.trim()) decision.context = input.context.trim()
  if (input.tradeoffs?.trim()) decision.tradeoffs = input.tradeoffs.trim()
  if (input.link?.trim()) decision.link = input.link.trim()
  if (input.date?.trim()) decision.date = input.date.trim()
  return { ...model, decisions: [...(model.decisions ?? []), decision] }
}

/** The decisions a target carries, in the order they were made. */
export function decisionsAbout(model: Model, target: string): Decision[] {
  return (model.decisions ?? []).filter((one) => one.target === target)
}

/** Supersedes one decision with another: the old one is marked, its words kept, the new one linked to it. */
export function supersedeDecision(model: Model, oldId: string, input: DecisionInput): Model {
  const old = (model.decisions ?? []).find((one) => one.id === oldId)
  if (!old) return model
  const decisions = (model.decisions ?? []).map((one) => (one.id === oldId ? { ...one, status: 'superseded' as DecisionStatus } : one))
  const successor: Decision = { id: nextId({ ...model, decisions }), target: old.target, statement: input.statement.trim(), status: 'accepted', supersedes: oldId }
  if (input.context?.trim()) successor.context = input.context.trim()
  if (input.tradeoffs?.trim()) successor.tradeoffs = input.tradeoffs.trim()
  if (input.link?.trim()) successor.link = input.link.trim()
  if (input.date?.trim()) successor.date = input.date.trim()
  return { ...model, decisions: [...decisions, successor] }
}
