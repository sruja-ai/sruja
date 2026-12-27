import type { Decision, Model } from '../model/types.ts'
import { namesOfTargets } from './targetName.ts'

const fields = ['statement', 'target', 'context', 'tradeoffs', 'date', 'link', 'status', 'supersedes'] as const

export type DecisionChange = {
  kind: 'Added' | 'Edited' | 'Removed' | 'Superseded'
  decision: Decision
  previous?: Decision
  targetName: string
  changed: (typeof fields)[number][]
}

/** Only full diagrams carry the decision log. Never infer changes from a structural baseline. */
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
    const targetName = decision.target === 'diagram' ? 'Whole diagram'
      : namesOfTargets(next ? after : before, [{ targetId: decision.target }])[0]!
    changes.push({ kind, decision, previous, changed, targetName })
  }
  return changes
}

/** Team notifications describe the event without copying rationale, ADR URLs or discussion. */
export function decisionLine({ kind, decision, changed, targetName }: DecisionChange): string {
  const fields = changed.length ? ' (' + changed.join(', ') + ')' : ''
  const replaces = decision.supersedes && kind === 'Added' ? ' · replaces ' + decision.supersedes : ''
  return kind + ' decision ' + decision.id + ' · ' + targetName + fields + replaces
}
