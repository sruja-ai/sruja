import { describe, expect, it } from 'vitest'
import { askedBy, edge, model, node } from '../../../testing/fixtures.ts'
import { singleInstanceService } from './singleInstanceService.ts'

const rule = 'core-stateful-service'
const targets = (m: ReturnType<typeof model>) => askedBy(rule, m).map((f) => f.targetId)

describe(rule, () => {
  it('asks what happens to the state when an instance dies, of a service with state in more than one copy', () => {
    const findings = askedBy(rule, model([node('rooms', 'service', { instances: 3, stateless: false })]))

    expect(findings.map((f) => [f.ruleId, f.severity, f.targetId, f.question])).toEqual([
      ['core-stateful-service', 'warn', 'rooms', 'What happens to its state when an instance dies?'],
    ])
  })

  it('is quiet while the service is stateless', () => {
    expect(targets(model([node('svc', 'service', { instances: 3, stateless: true })]))).toEqual([])
    // Nothing chosen is stateless.
    expect(targets(model([node('svc', 'service', { instances: 3 })]))).toEqual([])
  })

  it('leaves one instance to the question about that instance, which then says what it keeps', () => {
    const one = model([node('rooms', 'service', { instances: 1, stateless: false }), node('lb', 'loadBalancer')], [edge('lb', 'rooms')])

    expect(targets(one)).toEqual([])
    expect(askedBy('core-single-instance-service', one).map((f) => f.why)).toEqual([`${singleInstanceService.why} It keeps state of its own, so a replacement starts without it.`])
  })

  it('only asks about services: a database keeps state, but that is what it is for', () => {
    expect(targets(model([node('db', 'database', { stateless: false }), node('nightly', 'job', { instances: 3, stateless: false })]))).toEqual([])
  })
})
