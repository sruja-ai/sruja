import { describe, expect, it } from 'vitest'
import { runRules } from '../../../rules/engine.ts'
import { core } from '../manifest.ts'
import { model, node } from '../../../testing/fixtures.ts'

describe('core-no-owner (spec 19, N.5)', () => {
  it('is off by default so existing diagrams ask nothing new', () => {
    const m = model([node('svc1', 'service'), node('job1', 'job'), node('db1', 'database')])
    const findings = runRules(m, [core])
    expect(findings.some((f) => f.ruleId === 'core-no-owner')).toBe(false)
  })

  it('asks gently of services, jobs, and data stores with no owner when enabled', () => {
    const m = {
      ...model([
        node('svc1', 'service'),
        node('job1', 'job'),
        node('db1', 'database'),
        { ...node('svc2', 'service'), about: { owner: 'Payments team' } },
        node('u1', 'user'),
        node('q1', 'queue'),
      ]),
      enabledRules: ['core-no-owner'],
    }
    const findings = runRules(m, [core]).filter((f) => f.ruleId === 'core-no-owner')
    expect(findings.map((f) => [f.targetId, f.severity, f.question])).toEqual([
      ['svc1', 'warn', 'Who owns this service?'],
      ['job1', 'warn', 'Who owns this service?'],
      ['db1', 'warn', 'Who owns this service?'],
    ])
  })

  it('an inherited owner answers the question: group, then diagram defaults (roadmap #166)', () => {
    const withGroup = {
      ...model([
        { ...node('zone1', 'group'), name: 'Raw zone', props: { kind: 'zone' }, about: { owner: 'Data team' } },
        { ...node('svc1', 'service'), parent: 'zone1' },
      ]),
      enabledRules: ['core-no-owner'],
    }
    expect(runRules(withGroup, [core]).some((f) => f.ruleId === 'core-no-owner')).toBe(false)

    const withDiagram = {
      ...model([node('svc1', 'service')]),
      about: { owner: 'Payments team' },
      enabledRules: ['core-no-owner'],
    }
    expect(runRules(withDiagram, [core]).some((f) => f.ruleId === 'core-no-owner')).toBe(false)
  })
})
