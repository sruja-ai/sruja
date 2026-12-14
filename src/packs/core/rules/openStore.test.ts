import { describe, expect, it } from 'vitest'
import { askedBy, edge, model, node } from '../../../testing/fixtures.ts'

const rule = 'core-open-store'

const writes = { interaction: 'writes' }

describe(rule, () => {
  it('asks what stops anyone writing to a store that says anyone may call it', () => {
    const findings = askedBy(rule, model(
      [node('api', 'service'), node('db', 'database', { access: 'open' })],
      [edge('api', 'db', writes)],
    ))
    expect(findings.map((f) => [f.severity, f.targetId])).toEqual([['high', 'db']])
  })

  it('is quiet where the store is not joined to anything, or takes accounts', () => {
    expect(askedBy(rule, model([node('db', 'database', { access: 'open' })]))).toEqual([])
    expect(askedBy(rule, model(
      [node('api', 'service'), node('db', 'database', { access: 'account' })],
      [edge('api', 'db', writes)],
    ))).toEqual([])
  })
})
