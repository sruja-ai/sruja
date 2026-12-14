import { describe, expect, it } from 'vitest'
import { askedBy, edge, model, node } from '../../../testing/fixtures.ts'

const rule = 'core-multi-tenant-shared'

const writes = { interaction: 'writes' }

describe(rule, () => {
  it('asks how one tenant\u2019s data stays apart from another\u2019s, of a multi-tenant store written by two services', () => {
    const findings = askedBy(rule, model(
      [node('orders', 'service'), node('billing', 'service'), node('db', 'database', { tenancy: 'multi-tenant' })],
      [edge('orders', 'db', writes), edge('billing', 'db', writes)],
    ))
    expect(findings.map((f) => [f.severity, f.targetId])).toEqual([['high', 'db']])
  })

  it('is quiet with one writer, or where the store is for one tenant', () => {
    expect(askedBy(rule, model(
      [node('orders', 'service'), node('db', 'database', { tenancy: 'multi-tenant' })],
      [edge('orders', 'db', writes)],
    ))).toEqual([])
    expect(askedBy(rule, model(
      [node('orders', 'service'), node('billing', 'service'), node('db', 'database', { tenancy: 'single-tenant' })],
      [edge('orders', 'db', writes), edge('billing', 'db', writes)],
    ))).toEqual([])
  })
})
