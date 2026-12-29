import { describe, expect, it } from 'vitest'
import { access, bindingFor, paymentsDrawing, withBindings } from '../../src/testing/decisionBindingsFixture.ts'
import { addDecision } from '../../src/model/decisions.ts'
import type { Model } from '../../src/model/types.ts'
import { core } from '../../src/packs/core/manifest.ts'
import { runRules } from '../../src/rules/engine.ts'
import { mergeFindings } from '../../src/rules/engine.ts'
import type { Finding } from '../../src/rules/types.ts'
import type { UnresolvedCheck } from '../../src/rules/decisionCheck.ts'
import { compareFiles, newUnresolved, unresolvedIdentity } from './diffData.ts'
import type { Review } from './review.ts'

/*
 * What one blocking finding is known by to the gate diff. A bound decision's finding is known apart
 * from another decision's on the same connection, and a finding without a binding is named exactly
 * as every release since v0.2.0 has named it.
 */

const reviewOf = (model: Model, blocking: Finding[] = [], unresolved: UnresolvedCheck[] = []): Review => ({
  file: { path: 'drawing.json', bytes: new TextEncoder().encode('{}'), revision: 'sha256:0' },
  model,
  packs: [core],
  findings: blocking,
  questions: mergeFindings(blocking),
  blocking,
  unresolved,
})

const reviewed = (model: Model): Review => {
  const every = runRules(model, [core], { includeDismissed: true })
  return reviewOf(model, every.filter((finding) => finding.kind === 'invariant'))
}

describe('the identity of a blocking finding in a diff', () => {
  it('an unresolved check the later drawing has and the earlier one did not is new, by identity', () => {
    const model = paymentsDrawing()
    const gone: UnresolvedCheck = { source: 'decision-binding', decisionId: 'd1', reasons: ['service-not-found'] }
    const unread: UnresolvedCheck = { source: 'decision-binding', at: 0, reasons: ['malformed-record'] }
    expect(newUnresolved(reviewOf(model, [], [gone]), reviewOf(model, [], [gone, unread]))).toEqual([unread])
    expect(newUnresolved(undefined, reviewOf(model, [], [gone]))).toEqual([gone])
    expect(newUnresolved(reviewOf(model, [], [gone]), reviewOf(model))).toEqual([])
    expect(unresolvedIdentity(gone)).toBe(JSON.stringify(['decision-binding', 'd1', null, null]))
    expect(unresolvedIdentity(unread)).toBe(JSON.stringify(['decision-binding', null, 0, null]))
    expect(unresolvedIdentity({ ...gone, edgeId: 'e1' })).not.toBe(unresolvedIdentity(gone))
  })

  it('the same connection under two decisions is two invariants', () => {
    const finance = access('svc-finance', 'db-payments', 'writes')
    const before = reviewed(paymentsDrawing([finance]))
    const decided = addDecision(paymentsDrawing([finance]), 'db-payments', { statement: 'Only Reporting may directly access the Payments DB.' })
    const after = reviewed(withBindings({ ...decided, nodes: [...decided.nodes, { id: 'svc-finance', type: 'service', name: 'Finance', props: {} }] }, [bindingFor(), bindingFor({ decisionId: 'd2', serviceId: 'svc-reporting' })]))

    expect(compareFiles([before], [after]).addedInvariants).toEqual([
      'core-decision-database-access@svc-finance->db-payments:violated#d1',
      'core-decision-database-access@svc-finance->db-payments:violated#d2',
    ])
  })

  it('an invariant without a binding keeps its identity', () => {
    const plain: Finding = { ruleId: 'core-timeout-budget', packId: 'core', severity: 'high', kind: 'invariant', outcome: 'violated', targetId: 'svc->db', question: 'What happens if this call takes longer than its caller waits?', why: 'w' }
    const withProperty = { ...plain, propertyKey: 'timeoutMs' }
    const model = paymentsDrawing()
    expect(compareFiles([reviewOf(model)], [reviewOf(model, [plain, withProperty])]).addedInvariants.toSorted()).toEqual(['core-timeout-budget@svc->db:violated', 'core-timeout-budget@svc->db:violated:timeoutMs'])
  })
})
