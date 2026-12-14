import { describe, expect, it } from 'vitest'
import { askedBy, edge, model, node } from '../../../testing/fixtures.ts'
import { singleInstanceService } from './singleInstanceService.ts'

const rule = 'core-single-instance-service'
const targets = (m: ReturnType<typeof model>) => askedBy(rule, m).map((f) => f.targetId)

describe(rule, () => {
  it('asks what happens when the only instance dies', () => {
    const findings = askedBy(rule, model([node('lb', 'loadBalancer'), node('svc', 'service', { instances: 1 })], [edge('lb', 'svc')]))

    // A service without state is told to run more than one copy, and that is the whole of it.
    expect(findings.map((f) => [f.ruleId, f.severity, f.targetId, f.question, f.suggestion])).toEqual([
      ['core-single-instance-service', 'high', 'svc', 'What happens when this instance dies?', 'Run at least two instances, or switch on autoscaling with a minimum of two.'],
    ])
  })

  it('is quiet when there is more than one instance', () => {
    expect(targets(model([node('lb', 'loadBalancer'), node('svc', 'service', { instances: 2 })], [edge('lb', 'svc')]))).toEqual([])
  })

  it('asks it too of a service that nothing sends to but something waits on, and says that nothing in the diagram starts it', () => {
    const findings = askedBy(rule, model([node('worker', 'service', { instances: 1 }), node('q', 'queue')], [edge('worker', 'q', { interaction: 'sends' })]))

    // Nobody gets errors while it is down, so this is not asked as firmly as it is of a service that is called.
    expect(findings.map((f) => [f.severity, f.targetId, f.question, f.why, f.suggestion])).toEqual([
      [
        'warn',
        'worker',
        'What happens when this instance dies?',
        'Nothing in this diagram calls this service: it is started by a caller that is not drawn, by messages it takes, or by a clock or a trigger. With one instance, a deploy, a crash or a lost node stops its work, and no caller is there to notice.',
        'Run at least two instances, or switch on autoscaling with a minimum of two. If it starts from a clock and ends, draw it as a job, which asks whether a run can start again and who notices when it does not run.',
      ],
    ])
  })

  /*
   * A queue hands work to this one; it calls nothing and nothing calls it. While it is down, messages wait rather than
   * anyone getting errors, so it is asked as gently as a worker nothing in the diagram starts.
   */
  it('asks gently about a worker that a queue hands to, drawn with the arrow from the queue', () => {
    const fed = model([node('worker', 'service', { instances: 1 }), node('q', 'queue')], [edge('q', 'worker', { interaction: 'takes' })])

    expect(askedBy(rule, fed).map((f) => [f.severity, f.targetId])).toEqual([['warn', 'worker']])
    // A caller as well as a queue makes it a service that is called.
    const both = model([node('worker', 'service', { instances: 1 }), node('q', 'queue'), node('lb', 'loadBalancer')], [edge('q', 'worker', { interaction: 'takes' }), edge('lb', 'worker')])
    expect(askedBy(rule, both).map((f) => [f.severity, f.targetId])).toEqual([['high', 'worker']])
  })

  it('leaves a service that nothing is joined to alone', () => {
    expect(targets(model([node('svc', 'service', { instances: 1 })]))).toEqual([])
  })

  it('says when the only instance keeps state of its own', () => {
    const findings = askedBy(rule, model([node('rooms', 'service', { instances: 1, stateless: false }), node('lb', 'loadBalancer')], [edge('lb', 'rooms')]))

    expect(findings.map((f) => f.why)).toEqual([`${singleInstanceService.why} It keeps state of its own, so a replacement starts without it.`])
  })

  /*
   * Found on the live site: a matching engine drawn with one instance and state of its own was told to run at least two. A second copy
   * of a service that keeps state is no answer until its state reaches that copy, and the two are kept from both being active.
   */
  it('asks how the state is replicated, who takes over, and how two active copies are prevented, of the only copy of a service that keeps state', () => {
    const findings = askedBy(rule, model([node('engine', 'service', { instances: 1, stateless: false }), node('lb', 'loadBalancer')], [edge('lb', 'engine')]))

    // The question is the rule's own, so one put aside stays put aside; the advice is the stateful service's.
    expect(findings.map((f) => [f.severity, f.question, f.suggestion])).toEqual([
      ['high', 'What happens when this instance dies?', 'Run a second copy, and say how its state is replicated, who takes over when this instance dies, and how two active copies are prevented.'],
    ])
  })

  it('asks the same of one that nothing calls, and goes on to say that work which ends is a job', () => {
    const findings = askedBy(rule, model([node('mover', 'service', { instances: 1, stateless: false }), node('q', 'queue')], [edge('q', 'mover', { interaction: 'takes' })]))

    expect(findings.map((f) => [f.severity, f.why, f.suggestion])).toEqual([
      [
        'warn',
        'Nothing in this diagram calls this service: it is started by a caller that is not drawn, by messages it takes, or by a clock or a trigger. With one instance, a deploy, a crash or a lost node stops its work, and no caller is there to notice. It keeps state of its own, so a replacement starts without it.',
        'Run a second copy, and say how its state is replicated, who takes over when this instance dies, and how two active copies are prevented. If it starts from a clock and ends, draw it as a job, which asks whether a run can start again and who notices when it does not run.',
      ],
    ])
  })

  it('gives a service that keeps state and one that does not a card each, since their advice differs', () => {
    const findings = askedBy(rule, model([node('engine', 'service', { instances: 1, stateless: false }), node('api', 'service', { instances: 1 }), node('lb', 'loadBalancer')], [edge('lb', 'engine'), edge('lb', 'api')]))

    expect(findings.map((f) => f.suggestion)).toEqual([
      'Run at least two instances, or switch on autoscaling with a minimum of two.',
      'Run a second copy, and say how its state is replicated, who takes over when this instance dies, and how two active copies are prevented.',
    ])
  })

  it('only asks about services', () => {
    expect(targets(model([node('lb', 'loadBalancer', { instances: 1 }), node('cache', 'cache', { instances: 1 })], [edge('lb', 'cache')]))).toEqual([])
  })

  it('treats a missing instance count as one', () => {
    expect(targets(model([node('lb', 'loadBalancer'), node('svc', 'service')], [edge('lb', 'svc')]))).toEqual(['svc'])
  })
})
