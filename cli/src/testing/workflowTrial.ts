import { isCalendarDate } from '../../../src/rules/policyControl.ts'

/** Local experiment only. No loader, scripts, external references or approval operations. */
type Change = 'api' | 'migration'
type Step = { id: string; when: Change; requires: 'approved' | 'verified'; owner: string; question: string; why: string; action: string; needs?: string }
type Plan = { version: string; steps: Step[] }
export type Fact = { step: string; revision: string; by: string; expires: string; outcome: 'verified' | 'approved' | 'rejected'; agent?: boolean }

export const workflow: Plan = {
  version: '1.0.0',
  steps: [
    { id: 'contract', when: 'api', requires: 'verified', owner: 'API team', question: 'Are the contract tests current', why: 'Clients rely on the response shape.', action: 'Run the contract suite on this revision.' },
    { id: 'rollback', when: 'migration', requires: 'verified', owner: 'Database team', question: 'Is there a rollback plan', why: 'A schema change can strand older readers.', action: 'Document how to restore the previous schema.' },
    { id: 'rehearse', when: 'migration', requires: 'verified', owner: 'Operations', question: 'Has the team rehearsed the rollback', why: 'A written rollback can still lose data.', action: 'Rehearse restoration on a disposable copy.', needs: 'rollback' },
    { id: 'owner', when: 'migration', requires: 'approved', owner: 'Data owner', question: 'Has the data owner approved the migration', why: 'Only the owner can accept the residual risk.', action: 'Request a decision for this exact migration.', needs: 'rehearse' },
  ],
}

function order(plan: Plan) {
  if (plan.steps.length === 0 || plan.steps.length > 32) throw Error('Expected 1–32 steps')
  const remaining = new Map(plan.steps.map(step => [step.id, step]))
  if (remaining.size !== plan.steps.length) throw Error('Duplicate step')
  const ordered: Step[] = []
  while (remaining.size) {
    const ready = [...remaining.values()].find(step => !step.needs || ordered.some(prev => prev.id === step.needs && prev.when === step.when))
    if (!ready) throw Error('Cycle or missing prerequisite')
    ordered.push(ready)
    remaining.delete(ready.id)
  }
  return ordered
}

export function expand(plan: Plan, kind: Change, revision: string, facts: Fact[]) {
  const steps = order(plan).filter(step => step.when === kind).map(step => {
    const records = facts.filter(fact => fact.step === step.id)
    const current = records.filter(record => record.revision === revision)
    const independent = current.filter(record => !record.agent)
    const fact = independent[0] ?? current[0] ?? records[0]
    const status = !fact ? 'missing'
      : independent.length > 1 ? 'ambiguous'
      : fact.revision !== revision ? 'superseded'
      : fact.agent ? 'proposed'
      : fact.outcome !== step.requires ? 'unresolved'
      : !fact.by.trim() || !isCalendarDate(fact.expires) ? 'incomplete'
      : fact.expires < '2026-12-25' ? 'expired' : 'current'
    return { ...step, records, status }
  })
  if (!steps.length) throw Error('Unknown change')
  const next = steps.find(step => step.status !== 'current')
  // Offer only the first unresolved step. Preserve the whole plan separately for inspection.
  const rules = steps.map(step => ({
    id: step.id, severity: 'warn', appliesTo: ['change'],
    when: { prop: step.id, eq: true },
    question: `${step.question} for ${revision}?`,
    why: `Evidence is ${step.status}. ${step.why}`, suggestion: step.owner + ' — ' + step.action,
  }))
  const props = Object.fromEntries(steps.map(step => [step.id, step === next]))
  const diagram = {
    version: 1, edges: [],
    blocks: [{ type: 'change', label: 'Proposed change', colour: '#217071', category: 'Review', extends: 'core.general',
      props: steps.map(step => ({ key: step.id, label: step.id, type: 'boolean' })) }],
    nodes: [{ id: kind, name: kind, type: 'change', props }],
    policies: [{ schemaVersion: 1, id: 'change-review', name: 'Change review', version: plan.version,
      maintainer: 'Fixture team', description: 'Advisory handoff for a proposed change.', rules }],
  }
  return { diagram, steps, next }
}
