import { describe, expect, it } from 'vitest'
import { askedBy, model, node } from '../../../testing/fixtures.ts'

const rule = 'core-db-no-backup'
const targets = (m: ReturnType<typeof model>) => askedBy(rule, m).map((f) => f.targetId)

describe(rule, () => {
  it('asks how the database is brought back after a mistake, while no backups are said to be taken', () => {
    const findings = askedBy(rule, model([node('db', 'database', { replicas: 3, backups: false })]))

    expect(findings.map((f) => [f.ruleId, f.severity, f.targetId, f.question])).toEqual([
      ['core-db-no-backup', 'warn', 'db', 'How is this database brought back after a mistake?'],
    ])
  })

  it('asks it of a database with one replica too: a mistake there has nothing to come back from', () => {
    expect(targets(model([node('db', 'database', { replicas: 1, backups: false })]))).toEqual(['db'])
  })

  it('is quiet about a store that can be made again: a mistake there is undone by making it again, not from a copy', () => {
    expect(targets(model([node('index', 'database', { replicas: 3, backups: false, stateful: false })]))).toEqual([])
  })

  it('is quiet when backups are taken', () => {
    expect(targets(model([node('db', 'database', { backups: true })]))).toEqual([])
  })

  it('only asks about databases', () => {
    expect(targets(model([node('svc', 'service', { backups: false }), node('files', 'fileStore', { backups: false })]))).toEqual([])
  })

  it('treats a missing value as no backups', () => {
    expect(targets(model([node('db', 'database')]))).toEqual(['db'])
  })
})
