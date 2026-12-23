import { beforeEach, describe, expect, it } from 'vitest'
import { planBlockTypeChange } from '../model/changeBlockType.ts'
import { blockSummary } from '../model/summary.ts'
import { parseModel } from '../model/validate.ts'
import { core } from '../packs/core/manifest.ts'
import type { PackManifest } from '../packs/types.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { createInitialState, useDiagram } from './store.ts'

const now = useDiagram.getState
const drawing = model([
  node('producer', 'service'),
  {
    ...node('messages', 'queue', { deadLetter: false, consumers: 4, vendorField: 'kept' }),
    name: 'Real-time stream',
    notes: 'Billing events',
    evidence: {
      '': { origin: 'inferred', tool: 'outline import' },
      consumers: { origin: 'imported', confirmedBy: 'Lee' },
      vendorField: { origin: 'human' },
    },
  },
  node('reader', 'service'),
], [
  edge('producer', 'messages', { interaction: 'sends', call: 'async' }, 'e1'),
  edge('messages', 'reader', { interaction: 'takes', call: 'async' }, 'e2'),
])

describe('Change type', () => {
  beforeEach(async () => {
    useDiagram.setState(createInitialState(), true)
    await now().replace(drawing)
  })

  it('preserves inherited Queue settings, rechecks findings and records one reversible edit', async () => {
    const before = now().model
    const rules = () => now().findings.map(finding => finding.ruleId)
    expect(rules()).toContain('core-queue-no-dead-letter')
    now().changeBlockType('messages', 'eventLog')
    const after = now().model
    expect(after).toEqual({
      ...before,
      nodes: before.nodes.map(block => block.id === 'messages' ? {
        ...block,
        type: 'eventLog',
        evidence: { ...block.evidence, '': { origin: 'human', tool: 'outline import' } },
      } : block),
    })
    expect(rules()).not.toContain('core-queue-no-dead-letter')
    now().undo()
    expect(now().model).toEqual(before)
    expect(rules()).toContain('core-queue-no-dead-letter')
    now().redo()
    expect(now().model).toEqual(after)
    const opened = await parseModel(JSON.parse(JSON.stringify(after)), [core])
    expect(opened).toMatchObject({ ok: true, model: after, warnings: [] })
  })

  it('previews losses and connection differences without editing, then removes only incompatible settings and evidence', () => {
    const before = structuredClone(now().model)
    const preview = planBlockTypeChange(now().model, now().packs, 'messages', 'service')
    expect(preview?.removed).toEqual(['Dead-letter queue', 'Consumers'])
    expect(preview?.relationships.map(link => link.differs)).toEqual([true, true])
    expect(now().model).toEqual(before)
    now().changeBlockType('messages', 'service')
    expect(now().model.nodes[1]?.props).toEqual({ vendorField: 'kept' })
    expect(now().model.nodes[1]?.evidence).toEqual({ '': { origin: 'human', tool: 'outline import' }, vendorField: { origin: 'human' } })
    expect(now().model.edges).toEqual(before.edges)
  })

  it('clears legacy evidence when a type change alters the implicit value it described', async () => {
    const evidence = { instances: { origin: 'inferred', confirmed: true }, stateless: { origin: 'human', confirmedBy: 'Lee' } } as const
    const legacy = { ...node('legacy', 'service'), evidence }
    const explicit = { ...node('explicit', 'service', { instances: 1 }), evidence }
    await now().replace(model([legacy, explicit]))
    expect(blockSummary([core], legacy.type, legacy.props, legacy.evidence)).toContain('1 instance (confirmed)')

    now().changeBlockType('legacy', 'apiGateway')
    const changed = now().model.nodes[0]!
    expect(changed.evidence?.instances).toBeUndefined()
    expect(changed.evidence?.stateless).toEqual(evidence.stateless)
    expect(blockSummary([core], changed.type, changed.props, changed.evidence)).toContain('2 instances (default)')
    now().undo()
    expect(now().model.nodes[0]).toEqual(legacy)
    now().redo()
    expect(now().model.nodes[0]).toEqual(changed)

    now().changeBlockType('explicit', 'apiGateway')
    expect(now().model.nodes[1]).toMatchObject({ props: { instances: 1 }, evidence })
  })

  it('keeps whole-block provenance and flags only explicit interaction conflicts', () => {
    const original = { origin: 'imported', tool: 'catalog', confirmedBy: 'Lee' } as const
    const source = model([
      node('producer', 'service'),
      { ...node('messages', 'queue'), evidence: { '': original } },
      node('reader', 'service'),
    ], [
      edge('producer', 'messages', { call: 'async' }, 'legacy'),
      edge('messages', 'reader', { interaction: 'unspecified' }, 'undecided'),
      edge('reader', 'messages', {}, 'absent'),
    ])
    const plan = planBlockTypeChange(source, [core], 'messages', 'service')
    expect(plan?.model.nodes[1]?.evidence).toEqual({ '': original, type: { origin: 'human' } })
    expect(plan?.relationships.map(link => link.differs)).toEqual([false, false, false])
    expect(plan?.model.edges).toEqual(source.edges)
  })

  it('ignores unknown, structural and unchanged types', () => {
    const before = now().history
    for (const type of ['missing', 'group', 'note', 'queue']) now().changeBlockType('messages', type)
    expect(now().history).toBe(before)
  })
})

describe('a shared key the new type defines more narrowly', () => {
  /** A kind of service that runs on two or three copies and takes calls from inside the system only: a service's keys with a narrower range and fewer choices. */
  const smallServices: PackManifest = {
    id: 'small-services',
    name: 'Small services',
    version: '1.0.0',
    description: '',
    palette: [
      {
        type: 'smallService',
        label: 'Small service',
        colour: '#4F6BED',
        category: 'Compute',
        extends: 'service',
        defaults: { instances: 2 },
        props: [
          { key: 'instances', label: 'Instances', type: 'number', min: 2, max: 3, step: 1 },
          { key: 'access', label: 'Who may call it', type: 'enum', options: [{ value: '', label: 'Not said' }, { value: 'internal', label: 'The system only' }] },
        ],
      },
    ],
  }

  it('removes a shared number outside the range the new type allows, and keeps one inside it', () => {
    const source = model([
      node('one-copy', 'service', { instances: 1, stateless: false }),
      node('two-copies', 'service', { instances: 2 }),
      node('three-copies', 'service', { instances: 3 }),
      node('four-copies', 'service', { instances: 4 }),
    ])
    const planFor = (id: string) => planBlockTypeChange(source, [core, smallServices], id, 'smallService')

    expect(planFor('one-copy')?.removed).toEqual(['Instances'])
    expect(planFor('one-copy')?.model.nodes[0]?.props).toEqual({ stateless: false })
    expect(planFor('four-copies')?.removed).toEqual(['Instances'])
    expect(planFor('two-copies')?.removed).toEqual([])
    expect(planFor('three-copies')?.model.nodes[2]?.props).toEqual({ instances: 3 })
  })

  it('removes a shared choice the new type does not offer, and keeps the one it does', () => {
    const source = model([
      node('open', 'service', { access: 'open', instances: 2 }),
      node('account', 'service', { access: 'account' }),
      node('internal', 'service', { access: 'internal' }),
    ])
    const planFor = (id: string) => planBlockTypeChange(source, [core, smallServices], id, 'smallService')

    expect(planFor('open')?.removed).toEqual(['Who may call it'])
    expect(planFor('open')?.model.nodes[0]?.props).toEqual({ instances: 2 })
    expect(planFor('account')?.removed).toEqual(['Who may call it'])
    expect(planFor('internal')?.removed).toEqual([])
    expect(planFor('internal')?.model.nodes[2]?.props).toEqual({ access: 'internal' })
  })
})
