import type { Decision, Model } from '../model/types.ts'
import { readDecisionBindings } from '../model/decisionBindings.ts'
import { namesOfTargets } from './targetName.ts'

const fields = ['statement', 'target', 'context', 'tradeoffs', 'date', 'link', 'status', 'supersedes'] as const

export type DecisionChange = {
  kind: 'Added' | 'Edited' | 'Removed' | 'Superseded' | 'Bound' | 'Unbound'
  decision: Decision
  previous?: Decision
  targetName: string
  changed: (typeof fields)[number][]
}

/** Only full diagrams carry the decision log. Never infer changes from a structural baseline. A decision bound to the drawing (#1124), bound anew, or unbound is a change of its own, beside its words. */
export function decisionHistory(before: Model, after: Model): DecisionChange[] {
  const old = new Map((before.decisions ?? []).map(d => [d.id, d]))
  const current = new Map((after.decisions ?? []).map(d => [d.id, d]))
  const changes: DecisionChange[] = []
  for (const id of new Set([...old.keys(), ...current.keys()])) {
    const previous = old.get(id)
    const next = current.get(id)
    const changed = previous && next ? fields.filter(key => previous[key] !== next[key]) : []
    if (previous && next && !changed.length) continue
    const decision = next ?? previous!
    const kind = !next ? 'Removed' : !previous ? 'Added' :
      changed.includes('status') && next.status === 'superseded' ? 'Superseded' : 'Edited'
    changes.push({ kind, decision, previous, changed, targetName: targetNameOf(next ? after : before, decision) })
  }
  const wasBound = new Map(readDecisionBindings(before.decisionBindings).bindings.map(one => [one.decisionId, JSON.stringify(one)]))
  const isBound = new Map(readDecisionBindings(after.decisionBindings).bindings.map(one => [one.decisionId, JSON.stringify(one)]))
  const bindingChange = (kind: 'Bound' | 'Unbound', id: string): DecisionChange | undefined => {
    const decision = current.get(id) ?? old.get(id)
    return decision === undefined ? undefined : { kind, decision, targetName: targetNameOf(current.has(id) ? after : before, decision), changed: [] }
  }
  const bound = [...isBound].filter(([id, record]) => wasBound.get(id) !== record).flatMap(([id]) => bindingChange('Bound', id) ?? [])
  const unbound = [...wasBound.keys()].filter(id => !isBound.has(id)).flatMap(id => bindingChange('Unbound', id) ?? [])
  return [...changes, ...bound, ...unbound]
}

const targetNameOf = (model: Model, decision: Decision): string =>
  decision.target === 'diagram' ? 'Whole diagram' : namesOfTargets(model, [{ targetId: decision.target }])[0] ?? decision.target

/** Team notifications describe the event without copying rationale, ADR URLs or discussion. */
export function decisionLine({ kind, decision, changed, targetName }: DecisionChange): string {
  const fields = changed.length ? ' (' + changed.join(', ') + ')' : ''
  const replaces = decision.supersedes && kind === 'Added' ? ' · replaces ' + decision.supersedes : ''
  return kind + ' decision ' + decision.id + ' · ' + targetName + fields + replaces
}
