import { describe, expect, it } from 'vitest'
import { manifest as aws } from '../../packs/aws/manifest.ts'
import { core } from '../../packs/core/manifest.ts'
import { model, node } from '../../testing/fixtures.ts'
import { readCompose } from './compose.ts'
import { applyDeployedChanges, diffDeployed } from './diff.ts'

describe('deployed diff and apply (spec 19, N.6)', () => {
  it('matches by normalized name and never guesses a rename across unmatched blocks', () => {
    const current = model(
      [
        { ...node('svc1', 'service'), name: 'Orders API' },
        { ...node('db1', 'database'), name: 'Legacy DB' },
      ],
      [],
    )
    const compose = readCompose(`
services:
  orders-api:
    image: node:22
    depends_on:
      - redis-cache
  redis-cache:
    image: redis:7
`)
    expect(compose.ok).toBe(true)
    if (!compose.ok) return

    const diff = diffDeployed(current, compose.model)
    expect(diff.matched.map((m) => [m.current.name, m.deployed.name])).toEqual([['Orders API', 'orders-api']])
    expect(diff.addedNodes.map((n) => n.name)).toEqual(['redis-cache'])
    expect(diff.missingNodes.map((n) => n.name)).toEqual(['Legacy DB'])
    expect(diff.addedEdges.map((e) => [e.fromName, e.toName])).toEqual([['Orders API', 'redis-cache']])

    const updated = applyDeployedChanges(
      current,
      diff,
      {
        addNodes: new Set(diff.addedNodes.map((n) => n.id)),
        addEdges: new Set(diff.addedEdges.map((e) => e.edge.id)),
        removeNodes: new Set(diff.missingNodes.map((n) => n.id)),
      },
      [core],
    )
    expect(updated.nodes.map((n) => n.name)).toEqual(['Orders API', 'redis-cache'])
    expect(updated.edges).toHaveLength(1)
  })

  it('keeps current diagram untouched when nothing is accepted', () => {
    const current = model([node('svc1', 'service')])
    const deployed = model([node('db1', 'database')])
    const diff = diffDeployed(current, deployed)
    const next = applyDeployedChanges(current, diff, {}, [core])
    expect(next).toEqual(current)
  })

  it('never offers people, client apps, external systems or stand-ins for removal', () => {
    const current = model(
      [
        { ...node('svc1', 'service'), name: 'orders-api' },
        { ...node('p1', 'user'), name: 'Customer' },
        { ...node('app1', 'client'), name: 'Phone app' },
        { ...node('ext1', 'externalSystem'), name: 'Email provider' },
        { ...node('stand1', 'database'), name: 'orders-db', standIn: true },
      ],
      [],
    )
    const compose = readCompose(`
services:
  payments-api:
    image: node:22
`)
    expect(compose.ok).toBe(true)
    if (!compose.ok) return

    const diff = diffDeployed(current, compose.model)
    expect(diff.addedNodes.map((n) => n.name)).toEqual(['payments-api'])
    expect(diff.missingNodes.map((n) => n.id)).toEqual(['svc1'])

    // Accepting every offered removal takes out only what a deployed file could name; the rest stand.
    const updated = applyDeployedChanges(current, diff, { removeNodes: new Set(diff.missingNodes.map((n) => n.id)) }, [core])
    expect(updated.nodes.map((n) => n.id)).toEqual(['p1', 'app1', 'ext1', 'stand1'])
  })

  it('a block of another pack brings that pack with it, and only that one', () => {
    const current = model([], [])
    const deployed = model([{ ...node('rds1', 'rds'), name: 'orders-db' }], [], [], [
      { id: 'core', version: '1.0.0' },
      { id: 'aws', version: '1.0.0' },
    ])
    const diff = diffDeployed(current, deployed, [core, aws])
    const updated = applyDeployedChanges(current, diff, { addNodes: new Set(['rds1']) }, [core, aws])
    expect(updated.nodes.map((n) => [n.name, n.type])).toEqual([['orders-db', 'rds']])
    expect(updated.packs.map((p) => p.id)).toEqual(['core', 'aws'])
  })
})
