import { describe, expect, it } from 'vitest'
import { addDecision } from '../../../model/decisions.ts'
import { unansweredFindings } from '../../../rules/answered.ts'
import { mergeFindings, questionKey } from '../../../rules/engine.ts'
import { access, bindingFor, paymentsDrawing, withBindings } from '../../../testing/decisionBindingsFixture.ts'
import { askedBy, edge, node } from '../../../testing/fixtures.ts'

/*
 * The core rule of #1124, read through the real engine and the real pack: what the review and the
 * canvas badges see when a decision is bound to a database and the one service that may reach it.
 */

const RULE = 'core-decision-database-access'

describe('the rule about who may reach straight into a database', () => {
  it('raises a violated invariant on the conflicting connection and an unverified one on a connection it cannot read', () => {
    const takes = edge('svc-reporting', 'db-payments', { interaction: 'takes' }, 'rpt-takes')
    const drawing = withBindings(paymentsDrawing([access('svc-payments', 'db-payments', 'reads'), access('svc-reporting', 'db-payments', 'read-write'), takes]), [bindingFor()])
    const found = askedBy(RULE, drawing)

    expect(found.map((finding) => [finding.targetId, finding.outcome])).toEqual([
      ['svc-reporting->db-payments', 'violated'],
      ['rpt-takes', 'unverified'],
    ])
    expect(found.every((finding) => finding.kind === 'invariant' && finding.severity === 'high' && finding.packId === 'core')).toBe(true)
    expect(found[0]?.why).toBe('Decision d1 permits only Payments to reach straight into Payments DB; this connection is from Reporting.')
    expect(found[1]?.why).toBe('Decision d1 may be contradicted on this connection, but the connection takes from the database, so who reaches whose data is not settled.')
  })

  it('carries the stable ids on the finding', () => {
    const drawing = withBindings(paymentsDrawing([access('svc-reporting', 'db-payments', 'writes')]), [bindingFor()])
    expect(askedBy(RULE, drawing)[0]?.decisionBinding).toEqual({ decisionId: 'd1', databaseId: 'db-payments', serviceId: 'svc-payments', callerId: 'svc-reporting' })
  })

  it('two decisions on one connection give two findings', () => {
    const decided = addDecision(paymentsDrawing([access('svc-payments', 'db-payments', 'reads'), access('svc-reporting', 'db-payments', 'reads')]), 'db-payments', { statement: 'Only Reporting may directly access the Payments DB.' })
    const both = withBindings({ ...decided, nodes: [...decided.nodes, node('svc-finance', 'service')], edges: [...decided.edges, access('svc-finance', 'db-payments', 'writes')] }, [bindingFor(), bindingFor({ decisionId: 'd2', serviceId: 'svc-reporting' })])
    const found = askedBy(RULE, both)

    expect(found.map((finding) => [finding.targetId, finding.decisionBinding?.decisionId]).toSorted()).toEqual([
      ['svc-finance->db-payments', 'd1'],
      ['svc-finance->db-payments', 'd2'],
      ['svc-payments->db-payments', 'd2'],
      ['svc-reporting->db-payments', 'd1'],
    ])
  })

  it('duplicate names change nothing', () => {
    const drawn = paymentsDrawing([access('svc-reporting', 'db-payments', 'writes')])
    const sameNames = withBindings({ ...drawn, nodes: drawn.nodes.map((one) => (one.id === 'svc-reporting' ? { ...one, name: 'Payments' } : one)) }, [bindingFor()])
    expect(askedBy(RULE, sameNames).map((finding) => finding.decisionBinding?.callerId)).toEqual(['svc-reporting'])
  })

  it('says nothing on a drawing without a binding', () => {
    expect(askedBy(RULE, paymentsDrawing([access('svc-reporting', 'db-payments', 'writes')]))).toEqual([])
  })

  it('asks about a line into the database that no other rule asks about', () => {
    // A line that says one block depends on the other reaches the database as far as the decision is concerned.
    const depends = edge('svc-reporting', 'db-payments', { interaction: 'depends' }, 'rpt-depends')
    const found = askedBy(RULE, withBindings(paymentsDrawing([access('svc-payments', 'db-payments', 'reads'), depends]), [bindingFor()]))
    expect(found.map((finding) => [finding.targetId, finding.outcome])).toEqual([['rpt-depends', 'unverified']])
  })

  it('answering one of two conflicting decisions on the same connection leaves the other open', () => {
    const decided = addDecision(paymentsDrawing([access('svc-payments', 'db-payments', 'reads'), access('svc-reporting', 'db-payments', 'reads')]), 'db-payments', { statement: 'Only Reporting may directly access the Payments DB.' })
    const both = withBindings({ ...decided, nodes: [...decided.nodes, node('svc-finance', 'service')], edges: [...decided.edges, access('svc-finance', 'db-payments', 'writes')] }, [bindingFor(), bindingFor({ decisionId: 'd2', serviceId: 'svc-reporting' })])
    const onFinance = askedBy(RULE, both).filter((finding) => finding.targetId === 'svc-finance->db-payments')
    const d2Card = mergeFindings(onFinance).find((question) => question.decisionBinding?.decisionId === 'd2')!
    const withAnswer = { ...both, comments: [{ id: 'c1', target: questionKey(d2Card), text: 'Tracked', author: 'A', at: '2026-12-29T00:00:00Z' }] }
    const left = unansweredFindings(withAnswer, onFinance)
    expect(left.map((finding) => finding.decisionBinding?.decisionId)).toEqual(['d1'])
  })
})
