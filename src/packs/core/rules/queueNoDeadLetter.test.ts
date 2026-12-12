import { describe, expect, it } from 'vitest'
import { askedBy, edge, model, node } from '../../../testing/fixtures.ts'

const rule = 'core-queue-no-dead-letter'
const targets = (m: ReturnType<typeof model>) => askedBy(rule, m).map((f) => f.targetId)

describe(rule, () => {
  it('asks what happens to a message that keeps failing, of a queue that is taken from and has no dead-letter', () => {
    const findings = askedBy(rule, model([node('q', 'queue'), node('worker', 'service')], [edge('q', 'worker', { interaction: 'takes' })]))

    expect(findings.map((f) => [f.ruleId, f.severity, f.targetId, f.question])).toEqual([
      ['core-queue-no-dead-letter', 'warn', 'q', 'What happens to a message that keeps failing?'],
    ])
  })

  it('is quiet with a dead-letter queue', () => {
    expect(targets(model([node('q', 'queue', { deadLetter: true }), node('worker', 'service')], [edge('q', 'worker', { interaction: 'takes' })]))).toEqual([])
  })

  it('leaves a queue that nothing takes from alone', () => {
    expect(targets(model([node('q', 'queue'), node('svc', 'service')], [edge('svc', 'q', { interaction: 'sends' })]))).toEqual([])
  })
})
