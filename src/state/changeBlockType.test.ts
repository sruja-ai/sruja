import { beforeEach, describe, expect, it } from 'vitest'
import { planBlockTypeChange } from '../model/changeBlockType.ts'
import { parseModel } from '../model/validate.ts'
import { core } from '../packs/core/manifest.ts'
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
        evidence: { ...block.evidence, '': { origin: 'human' } },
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
    expect(now().model.nodes[1]?.evidence).toEqual({ '': { origin: 'human' }, vendorField: { origin: 'human' } })
    expect(now().model.edges).toEqual(before.edges)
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
