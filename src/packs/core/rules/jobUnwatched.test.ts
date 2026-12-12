import { describe, expect, it } from 'vitest'
import { askedBy, edge, model, node } from '../../../testing/fixtures.ts'

const rule = 'core-job-unwatched'
const targets = (m: ReturnType<typeof model>) => askedBy(rule, m).map((f) => f.targetId)
const nightly = () => [node('nightly', 'job'), node('db', 'database')]
const toDb = () => [edge('nightly', 'db', { interaction: 'read-write' })]

describe(rule, () => {
  it('asks who notices when the job does not run, of a job in use that nobody is told about', () => {
    const findings = askedBy(rule, model(nightly(), toDb()))

    expect(findings.map((f) => [f.ruleId, f.severity, f.targetId, f.question])).toEqual([
      ['core-job-unwatched', 'warn', 'nightly', 'Who notices when this job does not run?'],
    ])
  })

  it('is quiet when someone is told', () => {
    expect(targets(model([node('nightly', 'job', { watched: true }), node('db', 'database')], toDb()))).toEqual([])
  })

  it('leaves a job that nothing is joined to alone', () => {
    expect(targets(model([node('nightly', 'job')]))).toEqual([])
  })
})
