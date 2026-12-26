import { describe, expect, it } from 'vitest'
import { manifest as aws } from '../../packs/aws/manifest.ts'
import { core } from '../../packs/core/manifest.ts'
import { runRules } from '../../rules/engine.ts'
import { model, node } from '../../testing/fixtures.ts'
import { readCompose } from './compose.ts'
import { applyDeployedChanges, confirmAmbiguous, deployedRecordOf, diffDeployed, toggleIgnoredIdentity } from './diff.ts'
import type { DeployedDiff } from './diff.ts'
import type { DeployedMemory } from '../../model/types.ts'
import { updateBlock } from '../../model/blockOps.ts'
import { interactionOf } from '../../model/connections.ts'
import { confirmEvidence } from '../../model/evidence.ts'
import { parseModel } from '../../model/validate.ts'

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

  it('keeps synthetic service defaults implicit when importing and applying deployed additions', () => {
    const deployed = readCompose(`
services:
  api:
    image: node:22
    scale: 3
  worker:
    image: node:22
    scale: 1
  unscaled:
    image: node:22
`)
    if (!deployed.ok) throw new Error(deployed.error)
    const expected = [{ instances: 3 }, { instances: 1 }, {}]
    expect(deployed.model.nodes.map((block) => block.props)).toEqual(expected)
    const current = model([])
    const diff = diffDeployed(current, deployed.model)
    const accepted = { addNodes: new Set(diff.addedNodes.map((block) => block.id)) }
    expect(applyDeployedChanges(current, diff, accepted, [core]).nodes.map((block) => block.props)).toEqual(expected)
  })

  it('stores only what the file gives, and records that the rest came from a file', () => {
    const deployed = readCompose('services:\n  proxy:\n    image: nginx\n  db:\n    image: postgres:17\n')
    if (!deployed.ok) throw new Error(deployed.error)
    const current = model([])
    const diff = diffDeployed(current, deployed.model)
    const added = applyDeployedChanges(current, diff, { addNodes: new Set(diff.addedNodes.map((block) => block.id)) }, [core])
    for (const { nodes } of [deployed.model, added]) {
      expect(nodes.map(({ props, evidence }) => ({ props, evidence }))).toEqual(
        nodes.map(() => ({ props: {}, evidence: { '': { origin: 'imported', tool: 'deployed file' } } })),
      )
    }
    // An imported block is not a guess, so nothing waits for a confirmation that would block CI.
    expect(runRules(added, [core]).filter(({ kind }) => kind === 'invariant')).toEqual([])
  })

  it('draws a dependency as an unspecified connection, and adds it as one', () => {
    const deployed = readCompose('services:\n  worker:\n    build: .\n    depends_on: [events, db]\n  events:\n    image: apache/kafka\n  db:\n    image: postgres:17\n')
    if (!deployed.ok) throw new Error(deployed.error)
    const current = model([])
    const diff = diffDeployed(current, deployed.model)
    const accepted = { addNodes: new Set(diff.addedNodes.map(({ id }) => id)), addEdges: new Set(diff.addedEdges.map((item) => item.edge.id)) }
    for (const { edges } of [deployed.model, applyDeployedChanges(current, diff, accepted, [core])]) {
      expect(edges.map((one) => [interactionOf(one), 'call' in one.props])).toEqual([['unspecified', false], ['unspecified', false]])
    }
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

// Reconciling the same deployment again and again (roadmap #171): confirmed renames are remembered
// within their scope, ignored differences stay put, and nothing is removed without a yes.
describe('reconcile repeated snapshots (roadmap #171)', () => {
  const currentWithHistory = () => {
    const current = model(
      [{ ...node('svc1', 'service'), name: 'Checkout API', about: { owner: 'Checkout team' } }],
      [],
    )
    return { ...current, decisions: [{ id: 'd1', target: 'svc1', statement: 'Keep the API stateless.', status: 'accepted' as const }] }
  }
  const composeOf = (name: string) =>
    readCompose(`
services:
  ${name}:
    image: node:22
`)

  it('offers a possible rename, and a confirmed one keeps the block exactly as it was', () => {
    const current = currentWithHistory()
    const snapshot = composeOf('checkout-api-v2')
    if (!snapshot.ok) throw new Error(snapshot.error)
    const layoutBefore = current.layout.svc1

    const diff = diffDeployed(current, snapshot.model, [core], undefined, 'compose:staging')
    expect(diff.matched).toEqual([])
    expect(diff.renameOptions.map((option) => [option.current.id, option.deployed.name])).toEqual([['svc1', 'checkout-api-v2']])

    const updated = applyDeployedChanges(current, diff, { renames: new Set(['checkout-api-v2']) }, [core])
    const renamed = updated.nodes.find((one) => one.id === 'svc1')!
    expect(renamed.name).toBe('checkout-api-v2')
    expect(renamed.about).toEqual({ owner: 'Checkout team' })
    expect(updated.decisions?.[0]?.target).toBe('svc1')
    expect(updated.layout.svc1).toEqual(layoutBefore)
  })

  it('a confirmed rename is remembered within its scope, so the next import has nothing to ask', () => {
    const current = currentWithHistory()
    const snapshot = composeOf('checkout-api-v2')
    if (!snapshot.ok) throw new Error(snapshot.error)
    const diff = diffDeployed(current, snapshot.model, [core], undefined, 'compose:staging')
    const memory = deployedRecordOf(diff, { renames: new Set(['checkout-api-v2']) }, undefined, { scope: 'compose:staging', at: '2026-12-17' })

    const again = diffDeployed(current, snapshot.model, [core], memory, 'compose:staging')
    expect(again.renameOptions).toEqual([])
    expect(again.addedNodes).toEqual([])
    expect(again.missingNodes).toEqual([])
    expect(again.matched.map((one) => one.current.id)).toEqual(['svc1'])
    expect(memory.scope).toBe('compose:staging')
    expect(memory.last).toEqual({ at: '2026-12-17', unresolved: 0, partial: false })
  })

  it('a scope remembered elsewhere is not offered here', () => {
    const current = currentWithHistory()
    const snapshot = composeOf('checkout-api-v2')
    if (!snapshot.ok) throw new Error(snapshot.error)
    const memory: DeployedMemory = { scope: 'kubernetes:production', mappings: { 'kubernetes:production:service:checkoutapiv2': 'svc1' }, ignored: [] }

    const diff = diffDeployed(current, snapshot.model, [core], memory, 'kubernetes:staging')
    expect(diff.matched).toEqual([])
    expect(diff.renameOptions.map((option) => option.current.id)).toEqual(['svc1'])
  })

  it('an ambiguous name is explained, not matched and not added', () => {
    const current = model([
      { ...node('a1', 'service'), name: 'Orders worker east' },
      { ...node('a2', 'service'), name: 'Orders worker west' },
    ])
    const snapshot = composeOf('orders-worker')
    if (!snapshot.ok) throw new Error(snapshot.error)

    const diff = diffDeployed(current, snapshot.model, [core], undefined, 'compose:staging')
    expect(diff.matched).toEqual([])
    expect(diff.addedNodes).toEqual([])
    expect(diff.ambiguous.map((one) => [one.deployed.name, one.options.map((option) => option.id)])).toEqual([
      ['orders-worker', ['a1', 'a2']],
    ])
  })

  it('a difference put aside stays put, and a material change to it is raised again', () => {
    const current = model([{ ...node('svc1', 'service'), name: 'Checkout API' }])
    const withExtra = readCompose(`
services:
  checkout-api:
    image: node:22
  temp-worker:
    image: node:22
`)
    if (!withExtra.ok) throw new Error(withExtra.error)
    const ignoredMemory: DeployedMemory = { scope: 'compose:staging', mappings: {}, ignored: ['compose:staging:service:tempworker'] }

    const quiet = diffDeployed(current, withExtra.model, [core], ignoredMemory, 'compose:staging')
    expect(quiet.addedNodes).toEqual([])
    expect(quiet.ignored.map((one) => one.name)).toEqual(['temp-worker'])

    // The same name, now a queue: a different thing, so it is raised again.
    const changed = readCompose(`
services:
  checkout-api:
    image: node:22
  temp-worker:
    image: redis:7
`)
    if (!changed.ok) throw new Error(changed.error)
    const resurfaced = diffDeployed(current, changed.model, [core], ignoredMemory, 'compose:staging')
    expect(resurfaced.addedNodes.map((one) => one.name)).toEqual(['temp-worker'])
  })

  it('an input that names fewer blocks says what is absent, and nothing is removed without a yes', () => {
    const current = model([
      { ...node('svc1', 'service'), name: 'Checkout API' },
      { ...node('db1', 'database'), name: 'Orders DB' },
    ])
    const partial = composeOf('checkout-api')
    if (!partial.ok) throw new Error(partial.error)

    const diff = diffDeployed(current, partial.model, [core], undefined, 'compose:staging')
    expect(diff.missingNodes.map((one) => one.name)).toEqual(['Orders DB'])
    const untouched = applyDeployedChanges(current, diff, {}, [core])
    expect(untouched).toBe(current)
    expect(untouched.nodes.map((one) => one.name)).toEqual(['Checkout API', 'Orders DB'])
  })

  it('the record of what the last import saw rides on the model, cleaned like the rest', async () => {
    const m = model([{ ...node('svc1', 'service'), name: 'Checkout API' }])
    const memory: DeployedMemory = {
      scope: 'compose:staging',
      mappings: { 'compose:staging:service:checkoutapiv2': 'svc1' },
      ignored: ['compose:staging:service:tempworker'],
      last: { at: '2026-12-17', unresolved: 0, partial: false },
    }
    const withMemory = { ...m, deployed: memory }
    const parsed = await parseModel(JSON.parse(JSON.stringify(withMemory)), [core])
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.model.deployed).toEqual(memory)

    const plain = await parseModel(JSON.parse(JSON.stringify(m)), [core])
    expect(plain.ok).toBe(true)
    if (!plain.ok) return
    expect('deployed' in plain.model).toBe(false)
  })

  it('a mapping survives a value being edited and its evidence confirmed', async () => {
    const memory: DeployedMemory = { scope: 'compose:staging', mappings: { 'compose:staging:service:checkoutapiv2': 'svc1' }, ignored: [] }
    const marked = {
      ...model([
        {
          ...node('svc1', 'service', { instances: 1 }),
          evidence: { instances: { origin: 'inferred' as const, tool: 'outline import', confirmedBy: 'Ada', confirmedAt: '2026-12-17T00:00:00Z' } },
        },
      ]),
      deployed: memory,
    }

    const edited = updateBlock(marked, 'svc1', { props: { instances: 2 } })
    expect(edited.deployed).toEqual(memory)
    // The edit dropped the guess's confirmation; confirming the new value leaves the mapping alone too.
    expect(edited.nodes[0]?.evidence?.instances?.confirmedBy).toBeUndefined()
    const confirmed = confirmEvidence(edited, 'svc1', 'instances', 'Ada', '2026-12-18T00:00:00Z')
    expect(confirmed.deployed).toEqual(memory)

    const parsed = await parseModel(JSON.parse(JSON.stringify(confirmed)), [core])
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.model.deployed).toEqual(memory)
  })
})

describe('reconcile helpers (roadmap #171)', () => {
  it('confirming one of an ambiguous pair asks about that one, and leaves the other ambiguous', () => {
    const current = model([
      { ...node('a1', 'service'), name: 'Orders worker east' },
      { ...node('a2', 'service'), name: 'Orders worker west' },
    ])
    const snapshot = readCompose(`
services:
  orders-worker:
    image: node:22
`)
    if (!snapshot.ok) throw new Error(snapshot.error)
    const diff = diffDeployed(current, snapshot.model, [core], undefined, 'compose:staging')
    expect(diff.ambiguous).toHaveLength(1)

    const chosen = confirmAmbiguous(diff, 'orders-worker', 'a2')
    expect(chosen.renameOptions.map((option) => option.current.id)).toEqual(['a2'])
    expect(chosen.ambiguous).toEqual([])
  })

  it('a difference put aside is reversible, by the identity it was put aside under', () => {
    const memory: DeployedMemory = { scope: 'compose:staging', mappings: {}, ignored: ['compose:staging:service:tempworker'] }
    expect(toggleIgnoredIdentity(memory, 'compose:staging:service:tempworker').ignored).toEqual([])
    const withoutIt: DeployedMemory = { scope: 'compose:staging', mappings: {}, ignored: [] }
    expect(toggleIgnoredIdentity(withoutIt, 'compose:staging:service:tempworker').ignored).toEqual(['compose:staging:service:tempworker'])
    // Another scope's put-aside is not touched here.
    const elsewhere: DeployedMemory = { scope: 'compose:staging', mappings: {}, ignored: ['kubernetes:prod:service:tempworker'] }
    expect(toggleIgnoredIdentity(elsewhere, 'kubernetes:prod:service:tempworker').ignored).toEqual([])
    expect(elsewhere.ignored).toEqual(['kubernetes:prod:service:tempworker'])
  })

  it('the sheet offers the renames, the ambiguous pairs, the put-aside section and the scope of the import', () => {
    const [source] = Object.values(import.meta.glob<string>('./../../panels/CompareDeployed.tsx', { eager: true, query: '?raw', import: 'default' }))
    const said = source ?? ''

    expect(said).toContain('deployedRecordOf')
    expect(said).toContain('useDeploymentPlan')
    const [plan] = Object.values(import.meta.glob<string>('./../../panels/useDeploymentPlan.ts', { eager: true, query: '?raw', import: 'default' }))
    expect(plan).toContain('confirmAmbiguous')
    expect(said).toContain('toggleIgnoredIdentity')
    expect(said).toContain('Put aside')
    expect(said).toContain('Which environment is this')
    expect(said).toContain('might be a rename of')
  })
})

describe('rename claiming and the record (whole-PR review)', () => {
  it('one block is offered for one deployed name, not for every name that could be it', () => {
    const current = model([{ ...node('a1', 'service'), name: 'Orders worker' }])
    const snapshot = readCompose(`
services:
  orders-worker-eu:
    image: node:22
  orders-worker-v2:
    image: node:22
`)
    if (!snapshot.ok) throw new Error(snapshot.error)

    const diff = diffDeployed(current, snapshot.model, [core], undefined, 'compose:staging')

    expect(diff.renameOptions).toHaveLength(1)
    expect(diff.renameOptions[0]!.current.id).toBe('a1')
    // The second name has nothing left to be: it stands as a block the drawing lacks.
    expect(diff.addedNodes).toHaveLength(1)
    const offered = diff.renameOptions[0]!.deployed.name
    expect(offered).not.toBe(diff.addedNodes[0]!.name)
    expect(['orders-worker-eu', 'orders-worker-v2']).toContain(offered)
    expect(['orders-worker-eu', 'orders-worker-v2']).toContain(diff.addedNodes[0]!.name)

    // Accepting every question at once cannot rename one block twice: the first ask wins.
    const updated = applyDeployedChanges(current, diff, { renames: new Set(['orders-worker-eu', 'orders-worker-v2']) }, [core])
    const renamed = updated.nodes.find((one) => one.id === 'a1')!
    expect([renamed.name, diff.renameOptions[0]!.deployed.name]).toEqual([diff.renameOptions[0]!.deployed.name, renamed.name] as unknown as [string, string])
  })

  it('a removal accepted is not counted as left without a yes', () => {
    const current = model([
      { ...node('svc1', 'service'), name: 'Checkout API' },
      { ...node('db1', 'database'), name: 'Orders DB' },
    ])
    const partial = readCompose(`
services:
  checkout-api:
    image: node:22
`)
    if (!partial.ok) throw new Error(partial.error)
    const diff = diffDeployed(current, partial.model, [core], undefined, 'compose:staging')

    const memory = deployedRecordOf(diff, { removeNodes: new Set(['db1']) }, undefined, { scope: 'compose:staging', at: '2026-12-18' })

    expect(memory.last).toEqual({ at: '2026-12-18', unresolved: 0, partial: true })
  })
})

describe('ambiguous claims (residual from the PR review)', () => {
  it('a block claimed by a unique rename is taken off an ambiguous list, which then reads as the rename it has become', () => {
    const current = model([
      { ...node('a1', 'service'), name: 'Orders worker' },
      { ...node('a2', 'service'), name: 'Orders worker helper' },
    ])
    const snapshot = readCompose(`
services:
  orders-worker-v2:
    image: node:22
  helper:
    image: node:22
`)
    if (!snapshot.ok) throw new Error(snapshot.error)

    const diff = diffDeployed(current, snapshot.model, [core], undefined, 'compose:staging')

    // helper has exactly one plausible block; orders-worker-v2, asked first, had two.
    expect(diff.ambiguous).toEqual([])
    expect(diff.renameOptions).toHaveLength(2)
    const currents = diff.renameOptions.map((option) => option.current.id).sort()
    expect(currents).toEqual(['a1', 'a2'])
    // No deployed name is answered by the same block twice.
    expect(new Set(diff.renameOptions.map((option) => option.current.id)).size).toBe(2)
  })

  it('confirming an ambiguity never stacks a second rename onto a block that already has one', () => {
    const current = model([
      { ...node('a1', 'service'), name: 'Orders worker' },
      { ...node('a2', 'service'), name: 'Orders worker helper' },
    ])
    const snapshot = readCompose(`
services:
  orders-worker-v2:
    image: node:22
  helper:
    image: node:22
`)
    if (!snapshot.ok) throw new Error(snapshot.error)
    const diff = diffDeployed(current, snapshot.model, [core], undefined, 'compose:staging')
    const withChoice = confirmAmbiguous(diff, 'orders-worker-v2', 'a1')

    // The entry is no longer ambiguous, so confirming it again is nothing at all.
    const again = confirmAmbiguous(withChoice, 'orders-worker-v2', 'a1')
    expect(again.renameOptions.filter((option) => option.current.id === 'a1')).toHaveLength(1)
  })
})

describe('the promotion of an ambiguity left with one block (residual, verified trace)', () => {
  it('a claimed block leaves the ambiguous row, is claimed as its promotion, and the name is not also an added node', () => {
    const current = model([
      { ...node('a1', 'service'), name: 'Orders worker' },
      { ...node('a2', 'service'), name: 'Orders worker helper' },
    ])
    const snapshot = readCompose(`
services:
  orders:
    image: node:22
  helper:
    image: node:22
`)
    if (!snapshot.ok) throw new Error(snapshot.error)

    const diff = diffDeployed(current, snapshot.model, [core], undefined, 'compose:staging')

    // helper answers itself with a2 alone; orders, left with a1, is a rename of it — and not an added block.
    expect(diff.renameOptions.map((option) => [option.current.id, option.deployed.name]).sort()).toEqual([
      ['a1', 'orders'],
      ['a2', 'helper'],
    ])
    expect(diff.ambiguous).toEqual([])
    expect(diff.addedNodes).toEqual([])
  })

  it('confirming a conflict onto a block that already has a rename leaves the row asking, without inventing a rename', () => {
    const a1 = node('a1', 'service')
    const a2 = node('a2', 'service')
    const diff: DeployedDiff = {
      matched: [],
      addedNodes: [],
      missingNodes: [],
      addedEdges: [],
      missingEdges: [],
      renameOptions: [{ current: a1, deployed: model([{ ...node('x', 'service'), name: 'orders' }]).nodes[0]! }],
      changedValues: [], ambiguous: [{ deployed: model([{ ...node('y', 'service'), name: 'helper' }]).nodes[0]!, options: [a1, a2] }],
      ignored: [],
    }

    const chosen = confirmAmbiguous(diff, 'helper', 'a1')

    // a1 is spoken for, so the row keeps asking — with a1 off its list — and no rename of a2 is invented.
    expect(chosen.renameOptions).toHaveLength(1)
    expect(chosen.ambiguous.map((entry) => entry.options.map((option) => option.id))).toEqual([['a2']])
  })
})
