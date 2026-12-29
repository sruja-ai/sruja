import { describe, expect, it } from 'vitest'
import { LEDGER_DB, bindingFor, paymentsDrawing, withBindings } from '../testing/decisionBindingsFixture.ts'
import { decisionHistory, decisionLine } from './decisionHistory.ts'

/*
 * The decision log of a comparison or a timeline (#1124 included): a decision bound to a database and
 * a service, or unbound, is a change beside the decision's own words, so a binding never moves while
 * every comparison says nothing changed.
 */

describe('the decision history of two versions', () => {
  it('binding and unbinding appear with one line each', () => {
    const drawing = paymentsDrawing()
    const bound = withBindings(drawing, [bindingFor()])

    const added = decisionHistory(drawing, bound)
    expect(added.map((change) => change.kind)).toEqual(['Bound'])
    expect(decisionLine(added[0]!)).toBe('Bound decision d1 · Payments DB')

    const removed = decisionHistory(bound, drawing)
    expect(removed.map((change) => change.kind)).toEqual(['Unbound'])
    expect(decisionLine(removed[0]!)).toBe('Unbound decision d1 · Payments DB')

    expect(decisionHistory(bound, withBindings(drawing, [bindingFor()]))).toEqual([])
  })

  it('a binding moved to another database is bound again, beside the decision’s own edit when it has one', () => {
    const bound = withBindings(paymentsDrawing(), [bindingFor()])
    const moved = withBindings({ ...bound, decisions: bound.decisions?.map((one) => (one.id === 'd1' ? { ...one, statement: 'Only Payments, or Ledger, may.' } : one)) }, [bindingFor({ databaseId: LEDGER_DB })])
    const changes = decisionHistory(bound, moved)
    expect(changes.map((change) => [change.kind, change.changed])).toEqual([['Edited', ['statement']], ['Bound', []]])
    expect(changes.every((change) => change.decision.id === 'd1' && change.targetName === 'Payments DB')).toBe(true)
  })

  it('says nothing for a binding to a decision the drawing does not carry', () => {
    const drawing = paymentsDrawing()
    expect(decisionHistory(drawing, withBindings(drawing, [bindingFor({ decisionId: 'd-nothing' })]))).toEqual([])
  })
})
