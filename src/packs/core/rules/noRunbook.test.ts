import { describe, expect, it } from 'vitest'
import { runRules } from '../../../rules/engine.ts'
import { core } from '../manifest.ts'
import { model, node } from '../../../testing/fixtures.ts'

const asked = (m: Parameters<typeof runRules>[0], rule: string) => runRules(m, [core]).filter((finding) => finding.ruleId === rule).map((finding) => finding.targetId)

describe('core-no-runbook (roadmap #165)', () => {
  it('is off by default so existing diagrams ask nothing new', () => {
    expect(asked(model([node('svc1', 'service'), node('job1', 'job')]), 'core-no-runbook')).toEqual([])
  })

  it('asks where the runbook is, of a service and a job with none, when enabled', () => {
    const m = { ...model([node('svc1', 'service'), node('job1', 'job'), node('db1', 'database'), node('q1', 'queue')]), enabledRules: ['core-no-runbook'] }

    expect(asked(m, 'core-no-runbook')).toEqual(['svc1', 'job1'])
  })

  it('the runbook counts only when it opens safely; the resolved one answers, the block\u2019s own words first', () => {
    const inherited = {
      ...model([
        { ...node('zone1', 'group'), props: { kind: 'zone' }, about: { runbook: 'https://wiki.example.com/zone' } },
        { ...node('svc1', 'service'), parent: 'zone1' },
      ]),
      enabledRules: ['core-no-runbook'],
    }
    expect(asked(inherited, 'core-no-runbook')).toEqual([])

    const unsafe = {
      ...model([{ ...node('svc1', 'service'), about: { runbook: 'javascript:alert(1)' } }]),
      enabledRules: ['core-no-runbook'],
    }
    expect(asked(unsafe, 'core-no-runbook')).toEqual(['svc1'])

    const prose = {
      ...model([{ ...node('svc1', 'service'), about: { runbook: 'ask the on-call' } }]),
      enabledRules: ['core-no-runbook'],
    }
    expect(asked(prose, 'core-no-runbook')).toEqual(['svc1'])
  })

  it('a question put aside stays aside, and filling the field clears it', () => {
    const dismissed = {
      ...model([node('svc1', 'service')]),
      dismissed: ['core-no-runbook:svc1'],
      enabledRules: ['core-no-runbook'],
    }
    expect(asked(dismissed, 'core-no-runbook')).toEqual([])

    const answered = {
      ...model([{ ...node('svc1', 'service'), about: { runbook: 'https://wiki.example.com/orders' } }]),
      enabledRules: ['core-no-runbook'],
    }
    expect(asked(answered, 'core-no-runbook')).toEqual([])
  })
})
