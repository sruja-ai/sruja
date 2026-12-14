import { describe, expect, it } from 'vitest'
import { askedBy, edge, model, node } from '../../../testing/fixtures.ts'

const rule = 'core-tenancy-unsaid'

const writes = { interaction: 'writes' }

describe(rule, () => {
  it('asks whether a shared store is for one tenant or many, while the tenancy is unsaid', () => {
    const findings = askedBy(rule, model(
      [node('orders', 'service'), node('billing', 'service'), node('db', 'database')],
      [edge('orders', 'db', writes), edge('billing', 'db', writes)],
    ))
    expect(findings.map((f) => [f.severity, f.targetId])).toEqual([['warn', 'db']])
  })

  it('is quiet once the tenancy is said, or where one service alone writes', () => {
    expect(askedBy(rule, model(
      [node('orders', 'service'), node('billing', 'service'), node('db', 'database', { tenancy: 'multi-tenant' })],
      [edge('orders', 'db', writes), edge('billing', 'db', writes)],
    ))).toEqual([])
    expect(askedBy(rule, model(
      [node('orders', 'service'), node('db', 'database')],
      [edge('orders', 'db', writes)],
    ))).toEqual([])
  })
})
