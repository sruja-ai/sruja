import { describe, expect, it } from 'vitest'
import { askedBy, edge, model, node } from '../../../testing/fixtures.ts'

const rule = 'core-internal-reached-from-outside'

describe(rule, () => {
  it('asks how people outside reach a block that takes the system only', () => {
    const findings = askedBy(rule, model(
      [node('visitor', 'user'), node('api', 'service', { access: 'internal' })],
      [edge('visitor', 'api')],
    ))
    expect(findings.map((f) => [f.severity, f.targetId])).toEqual([['high', 'api']])
  })

  it('is quiet where what takes the system only is reached from inside, or takes accounts', () => {
    expect(askedBy(rule, model(
      [node('web', 'service'), node('visitor', 'user'), node('api', 'service', { access: 'account' })],
      [edge('web', 'api'), edge('visitor', 'web')],
    ))).toEqual([])
  })
})
