import { describe, expect, it } from 'vitest'
import { askedBy, edge, model, node } from '../../../testing/fixtures.ts'

const rule = 'core-job-not-restartable'
const targets = (m: ReturnType<typeof model>) => askedBy(rule, m).map((f) => f.targetId)
const nightly = () => [node('nightly', 'job'), node('db', 'database')]
const toDb = () => [edge('nightly', 'db', { interaction: 'read-write' })]

describe(rule, () => {
  it('asks what happens if the job stops halfway, of a job in use that cannot start again', () => {
    const findings = askedBy(rule, model(nightly(), toDb()))

    expect(findings.map((f) => [f.ruleId, f.severity, f.targetId, f.question])).toEqual([
      ['core-job-not-restartable', 'warn', 'nightly', 'What happens if this job stops halfway?'],
    ])
  })

  it('is quiet when a run can start again', () => {
    expect(targets(model([node('nightly', 'job', { restartable: true }), node('db', 'database')], toDb()))).toEqual([])
  })

  it('leaves a job that nothing is joined to alone', () => {
    expect(targets(model([node('nightly', 'job')]))).toEqual([])
  })

  it('only asks about jobs', () => {
    expect(targets(model([node('svc', 'service', { restartable: false }), node('db', 'database')], [edge('svc', 'db')]))).toEqual([])
  })
})
