import { describe, expect, it } from 'vitest'
import { runRules } from '../../../rules/engine.ts'
import { core } from '../manifest.ts'
import { model, node } from '../../../testing/fixtures.ts'

const asked = (m: Parameters<typeof runRules>[0], rule: string) => runRules(m, [core]).filter((finding) => finding.ruleId === rule).map((finding) => finding.targetId)

describe('core-no-dashboard (roadmap #165)', () => {
  it('is off by default so existing diagrams ask nothing new', () => {
    expect(asked(model([node('svc1', 'service'), node('job1', 'job')]), 'core-no-dashboard')).toEqual([])
  })

  it('asks where the health is checked, of a service only, when enabled', () => {
    const m = { ...model([node('svc1', 'service'), node('job1', 'job'), node('db1', 'database')]), enabledRules: ['core-no-dashboard'] }

    expect(asked(m, 'core-no-dashboard')).toEqual(['svc1'])
  })

  it('the dashboard counts only when it opens safely; an inherited one answers', () => {
    const withGroup = {
      ...model([
        { ...node('zone1', 'group'), props: { kind: 'zone' }, about: { dashboard: 'https://grafana.example.com/zone' } },
        { ...node('svc1', 'service'), parent: 'zone1' },
      ]),
      enabledRules: ['core-no-dashboard'],
    }
    expect(asked(withGroup, 'core-no-dashboard')).toEqual([])

    const unsafe = {
      ...model([{ ...node('svc1', 'service'), about: { dashboard: 'http://' } }]),
      enabledRules: ['core-no-dashboard'],
    }
    expect(asked(unsafe, 'core-no-dashboard')).toEqual(['svc1'])
  })

  it('a question put aside stays aside', () => {
    const dismissed = {
      ...model([node('svc1', 'service')]),
      dismissed: ['core-no-dashboard:svc1'],
      enabledRules: ['core-no-dashboard'],
    }
    expect(asked(dismissed, 'core-no-dashboard')).toEqual([])
  })
})
