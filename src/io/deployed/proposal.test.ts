import { describe, expect, it } from 'vitest'
import { DEPLOYED_SOURCE } from '../../model/evidence.ts'
import { core } from '../../packs/core/manifest.ts'
import { edge, model, node } from '../../testing/fixtures.ts'
import { acceptRest } from '../proposedChange.ts'
import { applyDeployedChanges, diffDeployed } from './diff.ts'
import type { DeployedDiff } from './diff.ts'
import { deployedProposal } from './proposal.ts'

const packs = [core]

describe('deployedProposal evidence attribution', () => {
  it('replaces prior evidence on changed values and renames while keeping untouched property evidence', () => {
    const api = {
      ...node('api', 'service', { instances: 2, stateless: true }),
      name: 'Orders API',
      evidence: {
        '': { origin: 'inferred' as const, tool: 'outline import', confirmedBy: 'Ada', confirmedAt: '2026-12-01T00:00:00Z' },
        instances: { origin: 'inferred' as const, tool: 'outline import', confirmedBy: 'Ada', confirmedAt: '2026-12-01T00:00:00Z' },
        stateless: { origin: 'human' as const, confirmedBy: 'Ada', confirmedAt: '2026-12-01T00:00:00Z' },
      },
    }
    const db = node('db', 'database')
    const base = model([api, db])
    const deployedApi = { ...node('dep-api', 'service', { instances: 5 }), name: 'orders-api-v2' }
    const diff: DeployedDiff = {
      matched: [{ current: api, deployed: deployedApi }],
      addedNodes: [],
      missingNodes: [],
      addedEdges: [],
      missingEdges: [],
      renameOptions: [{ current: api, deployed: deployedApi }],
      ambiguous: [],
      changedValues: [{ current: api, key: 'instances', label: 'Instances', from: 2, to: 5 }],
      ignored: [],
    }

    const plan = deployedProposal(base, diff, packs, 'compose:prod', 'compose.yml')
    const draft = plan.build(new Set([0, 1]))
    const nextApi = draft.nodes.find((one) => one.id === 'api')!
    expect(nextApi.name).toBe('orders-api-v2')
    expect(nextApi.props.instances).toBe(5)
    expect(nextApi.evidence).toEqual({
      '': { origin: 'imported', tool: DEPLOYED_SOURCE },
      instances: { origin: 'imported', tool: DEPLOYED_SOURCE },
      stateless: { origin: 'human', confirmedBy: 'Ada', confirmedAt: '2026-12-01T00:00:00Z' },
    })
    expect(draft.nodes.find((one) => one.id === 'db')).toEqual(db)
  })

  it('stamps imported deployed-file evidence when a changed block had no prior evidence', () => {
    const base = model([node('api', 'service', { instances: 2 })])
    const file = model([node('api', 'service', { instances: 4 })])
    const plan = deployedProposal(base, diffDeployed(base, file, packs), packs, 'compose:prod', 'compose.yml')
    const draft = plan.build(new Set([0]))
    expect(draft.nodes[0]?.evidence).toEqual({
      instances: { origin: 'imported', tool: DEPLOYED_SOURCE },
    })
  })

  it('preserves edge evidence on added edges in applyDeployedChanges and deployedProposal', () => {
    const base = model([node('api', 'service'), node('db', 'database')])
    const depEdge = {
      ...edge('api', 'db', {}, 'dep-e1'),
      evidence: { '': { origin: 'imported' as const, tool: DEPLOYED_SOURCE } },
    }
    const diff: DeployedDiff = {
      matched: [],
      addedNodes: [],
      missingNodes: [],
      addedEdges: [{ edge: depEdge, fromName: 'api', toName: 'db', fromKey: 'cur:api', toKey: 'cur:db' }],
      missingEdges: [],
      renameOptions: [],
      ambiguous: [],
      changedValues: [],
      ignored: [],
    }

    const direct = applyDeployedChanges(base, diff, { addEdges: new Set(['dep-e1']) }, packs)
    expect(direct.edges[0]?.evidence).toEqual({ '': { origin: 'imported', tool: DEPLOYED_SOURCE } })

    const plan = deployedProposal(base, diff, packs, 'compose:prod', 'compose.yml')
    const viaPlan = plan.build(new Set([0]))
    expect(viaPlan.edges[0]?.evidence).toEqual({ '': { origin: 'imported', tool: DEPLOYED_SOURCE } })
  })
})

describe('deployedProposal unknown value detection', () => {
  it.each([
    ['unspecified', 'unspecified'],
    ['spaced UNSPECIFIED', '  UNSPECIFIED '],
    ['empty string', ''],
    ['null', null],
    ['array containing unknown', ['ok', 'unknown']],
    ['array containing null', [1, null]],
    ['object containing tbd', { region: 'tbd' }],
    ['nested object containing question mark', { meta: { tier: '?' } }],
  ])('flags %s as unverified and excludes it from acceptRest', async (_label, to) => {
    const base = model([node('api', 'service', { instances: 2 })])
    const diff: DeployedDiff = {
      matched: [],
      addedNodes: [],
      missingNodes: [],
      addedEdges: [],
      missingEdges: [],
      renameOptions: [],
      ambiguous: [],
      changedValues: [{ current: base.nodes[0]!, key: 'instances', label: 'Instances', from: 2, to: to as never }],
      ignored: [],
    }

    const plan = deployedProposal(base, diff, packs, 'compose:prod', 'compose.yml')
    expect(plan.items[0]?.unverified).toBe(true)
    const chosen = await acceptRest(plan, new Set(), new Set(), packs)
    expect(chosen.size).toBe(0)
  })
})
