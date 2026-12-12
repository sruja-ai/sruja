import { describe, expect, it } from 'vitest'
import { askedBy, model, node } from '../../../testing/fixtures.ts'

const rule = 'core-file-store-one-copy'
const targets = (m: ReturnType<typeof model>) => askedBy(rule, m).map((f) => f.targetId)

describe(rule, () => {
  it('asks what happens if the store is lost, firmly, while one copy holds files that can be made nowhere else', () => {
    const findings = askedBy(rule, model([node('uploads', 'fileStore', { copies: 1, rebuildable: false })]))

    expect(findings.map((f) => [f.ruleId, f.severity, f.targetId, f.question])).toEqual([
      ['core-file-store-one-copy', 'high', 'uploads', 'What happens if this store is lost?'],
    ])
  })

  it('asks it as something worth knowing when everything in the store can be made again', () => {
    const findings = askedBy(rule, model([node('renditions', 'fileStore', { copies: 1, rebuildable: true })]))

    expect(findings.map((f) => [f.severity, f.why])).toEqual([
      ['info', 'One copy, but everything here can be made again. Losing it costs the time to make it all again, not the files themselves.'],
    ])
  })

  it('is quiet when there is more than one copy', () => {
    expect(targets(model([node('files', 'fileStore', { copies: 2 })]))).toEqual([])
    expect(targets(model([node('files', 'fileStore', { copies: 3, rebuildable: false })]))).toEqual([])
  })

  it('leaves a database to its own question about copies', () => {
    expect(targets(model([node('db', 'database', { replicas: 1 })]))).toEqual([])
  })

  it('treats a missing count as one copy', () => {
    expect(targets(model([node('files', 'fileStore')]))).toEqual(['files'])
  })
})
