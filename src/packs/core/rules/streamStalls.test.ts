import { describe, expect, it } from 'vitest'
import { askedBy, edge, model, node } from '../../../testing/fixtures.ts'
import { streamStalls } from './streamStalls.ts'

const rule = 'core-stream-stalls'
const question = 'What happens when this stream stalls?'
const asks = (nodes: ReturnType<typeof node>[], edges: ReturnType<typeof edge>[]) => askedBy(rule, model(nodes, edges)).map((f) => [f.targetId, f.severity])

describe(rule, () => {
  it('asks what happens when a stream stalls, firmly, where no time is set on purpose and a service is at one end', () => {
    const findings = askedBy(rule, model([node('app', 'client'), node('gateway', 'service')], [edge('app', 'gateway', { interaction: 'stream', timeoutMs: 0 })]))

    expect(findings).toEqual([{ ruleId: 'core-stream-stalls', packId: 'core', severity: 'high', kind: 'advisory', targetId: 'app->gateway', question, why: streamStalls.why, suggestion: streamStalls.suggestion }])
  })

  it('asks the same question gently while no time has been chosen', () => {
    // A new stream starts with nothing chosen. That is not a decision to wait for good, so it is not asked firmly.
    const findings = askedBy(rule, model([node('app', 'client'), node('gateway', 'service')], [edge('app', 'gateway', { interaction: 'stream' })]))

    expect(findings).toEqual([
      {
        ruleId: 'core-stream-stalls',
        packId: 'core',
        severity: 'warn',
        kind: 'advisory',
        targetId: 'app->gateway',
        question,
        why: 'No time has been chosen for how long this stream may send nothing. Until one has, it stays open for as long as both ends keep it.',
        suggestion: 'Decide how long it may send nothing before it is treated as lost, or enter 0 if it really has no such time.',
      },
    ])
  })

  it('is quiet when the stream has a time', () => {
    expect(asks([node('app', 'client'), node('gateway', 'service')], [edge('app', 'gateway', { interaction: 'stream', timeoutMs: 30000 })])).toEqual([])
  })

  it('is asked whichever end is inside the system, and once of a stream with both ends inside', () => {
    const page = node('page', 'client')
    const api = node('api', 'service')
    const build = node('build', 'job')
    const files = node('logs', 'fileStore')

    // The page receives tokens from the service.
    expect(asks([api, page], [edge('api', 'page', { interaction: 'stream' })])).toEqual([['api->page', 'warn']])
    expect(asks([build, files], [edge('build', 'logs', { interaction: 'stream' })])).toEqual([['build->logs', 'warn']])
    expect(asks([page, api], [edge('page', 'api', { interaction: 'stream' }), edge('api', 'page', { interaction: 'stream' })])).toEqual([['page->api', 'warn'], ['api->page', 'warn']])
  })

  it('is not asked of a stream between two things outside the system: their own wait is theirs', () => {
    const phone = node('phone', 'client')
    const theirs = node('theirs', 'client')
    const carrier = node('carrier', 'externalSystem')
    const balancer = node('lb', 'loadBalancer')

    expect(asks([phone, theirs], [edge('phone', 'theirs', { interaction: 'stream' })])).toEqual([])
    expect(asks([phone, carrier], [edge('phone', 'carrier', { interaction: 'stream' })])).toEqual([])
    // A load balancer waits on its own settings, which the connection does not carry, like a call it hands over.
    expect(asks([carrier, balancer], [edge('carrier', 'lb', { interaction: 'stream' })])).toEqual([])
  })

  it('is not asked of a connection that is not a stream, with or without a timeout', () => {
    expect(asks([node('svc', 'service'), node('db', 'database')], [edge('svc', 'db', { timeoutMs: 0 })])).toEqual([])
  })
})
