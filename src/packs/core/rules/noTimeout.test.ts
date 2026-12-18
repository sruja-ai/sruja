import { describe, expect, it } from 'vitest'
import type { Props } from '../../../model/types.ts'
import { runRules } from '../../../rules/engine.ts'
import { askedBy, edge, model, node } from '../../../testing/fixtures.ts'
import { core } from '../manifest.ts'
import type { PackManifest } from '../../types.ts'
import { noTimeout } from './noTimeout.ts'

const rule = 'core-no-timeout'
const question = 'What happens when the downstream hangs?'

describe(rule, () => {
  it('asks firmly what happens when the downstream hangs, of a call with no timeout on purpose', () => {
    const findings = askedBy(rule, model([node('svc', 'service'), node('db', 'database')], [edge('svc', 'db', { call: 'sync', timeoutMs: 0 })]))

    expect(findings).toEqual([{ ruleId: 'core-no-timeout', packId: 'core', severity: 'high', targetId: 'svc->db', question, why: noTimeout.why, suggestion: noTimeout.suggestion, kind: 'invariant', outcome: 'violated' }])
  })

  it('asks the same question gently, and says what to do, while no timeout has been chosen', () => {
    // A new connection starts with nothing chosen. That is not a decision to wait for good, so it is not an alarm.
    const findings = askedBy(rule, model([node('svc', 'service'), node('db', 'database')], [edge('svc', 'db', { call: 'sync', timeoutMs: null })]))

    expect(findings).toEqual([
      {
        ruleId: 'core-no-timeout',
        packId: 'core',
        severity: 'warn',
        targetId: 'svc->db',
        question,
        why: 'No timeout has been chosen for this call yet. Until one is, it waits as long as the downstream takes.',
        suggestion: 'Pick a timeout shorter than your own caller waits, or enter 0 if this call really has none.',
        kind: 'advisory',
      },
    ])
  })

  it('asks it of a call, a read and a write, which all wait, and not of one that sends, takes, depends or implements', () => {
    const asks = (interaction: string) => askedBy(rule, model([], [edge('svc', 'db', { interaction, timeoutMs: 0 })])).map((f) => f.targetId)

    expect(asks('call')).toEqual(['svc->db'])
    expect(asks('reads')).toEqual(['svc->db'])
    expect(asks('writes')).toEqual(['svc->db'])
    expect(asks('read-write')).toEqual(['svc->db'])
    expect(asks('sends')).toEqual([])
    expect(asks('takes')).toEqual([])
    expect(asks('depends')).toEqual([])
    expect(asks('implements')).toEqual([])
  })

  it('is quiet when the connection has a timeout', () => {
    expect(askedBy(rule, model([], [edge('svc', 'db', { call: 'sync', timeoutMs: 2000 })]))).toEqual([])
  })

  it('is quiet for an asynchronous connection', () => {
    expect(askedBy(rule, model([], [edge('svc', 'db', { call: 'async', timeoutMs: null })]))).toEqual([])
    expect(askedBy(rule, model([], [edge('svc', 'db', { call: 'async', timeoutMs: 0 })]))).toEqual([])
  })

  it('treats a connection with nothing set as a synchronous call whose timeout has not been chosen', () => {
    expect(askedBy(rule, model([], [edge('svc', 'db', {})])).map((f) => [f.targetId, f.severity])).toEqual([['svc->db', 'warn']])
  })

  it('is quiet for a call a person makes into the system: nothing of the system waits behind them', () => {
    expect(askedBy(rule, model([node('patient', 'user'), node('svc', 'service')], [edge('patient', 'svc')]))).toEqual([])
    expect(askedBy(rule, model([node('patient', 'user'), node('svc', 'service')], [edge('patient', 'svc', { timeoutMs: 0 })]))).toEqual([])
  })

  it('is quiet for a call a load balancer makes: it waits on its own settings, which the connection does not carry', () => {
    const balanced = model([node('lb', 'loadBalancer'), node('svc', 'service')], [edge('lb', 'svc', { timeoutMs: 0 })])

    expect(askedBy(rule, balanced)).toEqual([])
    expect(askedBy(rule, model([node('lb', 'loadBalancer'), node('svc', 'service')], [edge('lb', 'svc')]))).toEqual([])
    // What the service calls is asked about as before.
    expect(askedBy(rule, model([node('lb', 'loadBalancer'), node('svc', 'service'), node('db', 'database')], [edge('lb', 'svc'), edge('svc', 'db')])).map((f) => f.targetId)).toEqual(['svc->db'])
  })

  it('is quiet for a line that starts outside the system: a person\'s app, or a system run by someone else', () => {
    // Nothing of the system waits behind what is outside it, so what a call into the system there waits for is not asked here.
    const starts = (type: string, props: Props = {}) =>
      askedBy(rule, model([node('outside', type, props), node('svc', 'service')], [edge('outside', 'svc', { timeoutMs: 0 })])).map((f) => f.targetId)

    expect(starts('client')).toEqual([])
    expect(starts('externalSystem')).toEqual([])
    expect(starts('externalSystem', { owned: false })).toEqual([])
    expect(askedBy(rule, model([node('phone', 'client'), node('svc', 'service')], [edge('phone', 'svc')]))).toEqual([])
  })

  it('asks it of what a system we run calls', () => {
    const ours = model([node('billing', 'externalSystem', { owned: true }), node('svc', 'service')], [edge('billing', 'svc', { timeoutMs: 0 })])

    expect(askedBy(rule, ours).map((f) => f.targetId)).toEqual(['billing->svc'])
  })

  /*
   * A run that reads its input to the end waits for good on purpose, and nothing waits behind it. So a job's line with no
   * timeout is not asked firmly: in real drawings four of five such questions were marked noise. While no timeout has
   * been chosen, the line is asked gently as any other.
   */
  it('asks gently, and not firmly, of what a job calls', () => {
    const job = model([node('nightly', 'job'), node('svc', 'service'), node('db', 'database')], [edge('nightly', 'svc', { timeoutMs: 0 }), edge('nightly', 'db', { timeoutMs: null })])

    expect(askedBy(rule, job).map((f) => [f.targetId, f.severity])).toEqual([['nightly->db', 'warn']])
  })

  it('asks it still of what the system calls in a system run by someone else', () => {
    expect(askedBy(rule, model([node('svc', 'service'), node('bank', 'externalSystem')], [edge('svc', 'bank', { timeoutMs: 0 })])).map((f) => f.targetId)).toEqual(['svc->bank'])
  })

  it('is quiet for a special kind of load balancer too', () => {
    const gate: PackManifest = {
      ...core,
      id: 'gate',
      palette: [{ ...core.palette.find((entry) => entry.type === 'loadBalancer')!, type: 'gateway', label: 'Gateway', extends: 'loadBalancer' }],
      rules: [],
    }
    const asked = runRules(model([node('gw', 'gateway'), node('svc', 'service')], [edge('gw', 'svc', { timeoutMs: 0 })]), [core, gate])

    expect(asked.map((finding) => finding.ruleId)).not.toContain(rule)
  })

  it('asks it still of what a service calls, with a person in the diagram', () => {
    const person = model([node('patient', 'user'), node('svc', 'service'), node('db', 'database')], [edge('patient', 'svc'), edge('svc', 'db')])

    expect(askedBy(rule, person).map((f) => f.targetId)).toEqual(['svc->db'])
  })
})
