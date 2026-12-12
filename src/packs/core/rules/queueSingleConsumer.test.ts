import { describe, expect, it } from 'vitest'
import { askedBy, edge, model, node } from '../../../testing/fixtures.ts'

const rule = 'core-queue-single-consumer'
const targets = (m: ReturnType<typeof model>) => askedBy(rule, m).map((f) => f.targetId)

describe(rule, () => {
  it('asks what happens when the consumer stops, of a queue that one worker takes from', () => {
    const findings = askedBy(rule, model([node('q', 'queue'), node('worker', 'service')], [edge('q', 'worker', { interaction: 'takes' })]))

    expect(findings.map((f) => [f.ruleId, f.severity, f.targetId, f.question])).toEqual([
      ['core-queue-single-consumer', 'warn', 'q', 'What happens when this consumer stops?'],
    ])
  })

  it('is quiet with more than one consumer', () => {
    expect(targets(model([node('q', 'queue', { consumers: 3 }), node('worker', 'service')], [edge('q', 'worker', { interaction: 'takes' })]))).toEqual([])
  })

  it('leaves a queue that nothing takes from alone', () => {
    expect(targets(model([node('q', 'queue'), node('svc', 'service')], [edge('svc', 'q', { interaction: 'sends' })]))).toEqual([])
    expect(targets(model([node('q', 'queue')]))).toEqual([])
  })

  it('sees a consumer drawn taking from the queue, and a job that takes too', () => {
    const theOtherWay = model([node('q', 'queue'), node('worker', 'service')], [edge('worker', 'q', { interaction: 'takes' })])
    const byAJob = model([node('q', 'queue'), node('nightly', 'job')], [edge('q', 'nightly', { interaction: 'takes' })])

    expect(targets(theOtherWay)).toEqual(['q'])
    expect(targets(byAJob)).toEqual(['q'])
    // A consumer drawn the other way round, reading from the queue, is one too.
    expect(targets(model([node('q', 'queue'), node('worker', 'service')], [edge('worker', 'q', { interaction: 'reads' })]))).toEqual(['q'])
  })

  it('treats a missing count as one consumer', () => {
    expect(targets(model([node('q', 'queue'), node('worker', 'service')], [edge('q', 'worker', { interaction: 'takes' })]))).toEqual(['q'])
  })
})
