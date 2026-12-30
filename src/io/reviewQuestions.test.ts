import { describe, expect, it } from 'vitest'
import type { Finding } from '../rules/types.ts'

import { blockingData, questionData } from './reviewQuestions.ts'

/* The findings the gate blocks on, as data: one row per rule, target and decision, with the stable ids a bound decision carries. */

const base: Finding = { ruleId: 'core-decision-database-access', packId: 'core', severity: 'high', kind: 'invariant', outcome: 'violated', targetId: 'svc-finance->db-payments', question: 'Who may reach straight into this database?', why: 'Decision d1 permits only Payments.' }

describe('the blocking findings as data', () => {
  it('two decisions on one connection give two rows with their bindings', () => {
    const rows = blockingData([
      { ...base, decisionBinding: { decisionId: 'd1', databaseId: 'db-payments', serviceId: 'svc-payments', callerId: 'svc-finance' } },
      { ...base, decisionBinding: { decisionId: 'd2', databaseId: 'db-payments', serviceId: 'svc-reporting', callerId: 'svc-finance' } },
    ])
    expect(rows).toEqual([
      { ruleId: base.ruleId, targetId: base.targetId, severity: 'high', kind: 'invariant', outcome: 'violated', binding: { decisionId: 'd1', databaseId: 'db-payments', serviceId: 'svc-payments', callerId: 'svc-finance' } },
      { ruleId: base.ruleId, targetId: base.targetId, severity: 'high', kind: 'invariant', outcome: 'violated', binding: { decisionId: 'd2', databaseId: 'db-payments', serviceId: 'svc-reporting', callerId: 'svc-finance' } },
    ])
  })

  it('a finding without a binding keeps its row and key as before', () => {
    expect(blockingData([base, { ...base }])).toEqual([{ ruleId: base.ruleId, targetId: base.targetId, severity: 'high', kind: 'invariant', outcome: 'violated' }])
  })

  it('a question carries the binding of its findings', () => {
    const bound = { ...base, decisionBinding: { decisionId: 'd1', databaseId: 'db-payments', serviceId: 'svc-payments', callerId: 'svc-finance' } }
    expect(questionData({ ...bound, findings: [bound] })).toMatchObject({ binding: bound.decisionBinding, targets: [base.targetId] })
    const { decisionBinding: _none, ...plain } = bound
    expect('binding' in questionData({ ...plain, findings: [plain] })).toBe(false)
  })
})
