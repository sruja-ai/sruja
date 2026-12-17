import { describe, expect, it } from 'vitest'
import { addDecision, cleanDecisions, decisionsAbout, supersedeDecision } from './decisions.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { parseModel } from './validate.ts'
import { updateBlock } from './ops.ts'
import { removeElements } from './ops.ts'
import { core } from '../packs/core/manifest.ts'

describe('architecture decisions (roadmap #172)', () => {
  it('stores only decisions that say something, and nothing when there are none', () => {
    expect(cleanDecisions(undefined)).toBeUndefined()
    expect(cleanDecisions([])).toBeUndefined()
    expect(cleanDecisions([{ id: 'd1', target: 'svc1', statement: '   ' }])).toBeUndefined()
    const cleaned = cleanDecisions([
      { id: 'd1', target: 'svc1', statement: 'Queue the fulfilment, do not call it.', status: 'accepted' },
      { id: 'd2', target: 'svc1', statement: '', status: 'accepted' },
    ])
    expect(cleaned).toEqual([{ id: 'd1', target: 'svc1', statement: 'Queue the fulfilment, do not call it.', status: 'accepted' }])
  })

  it('records a decision on a block, with the words given and nothing invented', () => {
    const m = model([node('svc1', 'service'), node('queue1', 'queue')])
    const next = addDecision(m, 'svc1', { statement: 'Queue the fulfilment, do not call it.', context: 'The queue smooths the lunchtime peak.', tradeoffs: 'The order is not placed until the worker runs.', link: 'https://example.com/adr/7', date: '2026-12-10' })

    const decisions = next.decisions ?? []
    expect(decisions).toHaveLength(1)
    expect(decisions[0]).toMatchObject({ target: 'svc1', statement: 'Queue the fulfilment, do not call it.', context: 'The queue smooths the lunchtime peak.', tradeoffs: 'The order is not placed until the worker runs.', link: 'https://example.com/adr/7', date: '2026-12-10', status: 'accepted' })
    expect(decisions[0]?.id).not.toBe('')
  })

  it('names the decisions a target carries, in the order they were made', () => {
    let m = model([node('svc1', 'service'), node('svc2', 'service'), node('e1-2', 'service')])
    m = addDecision(m, 'svc1', { statement: 'First choice.' })
    m = addDecision(m, 'svc2', { statement: 'Another block.' })
    m = addDecision(m, 'svc1', { statement: 'Second choice.' })

    expect(decisionsAbout(m, 'svc1').map((one) => one.statement)).toEqual(['First choice.', 'Second choice.'])
    expect(decisionsAbout(m, 'svc2')).toHaveLength(1)
  })

  it('a later decision supersedes an earlier one, and the earlier words stand', () => {
    let m = model([node('svc1', 'service'), node('queue1', 'queue')])
    m = addDecision(m, 'svc1', { statement: 'Call fulfilment directly.', context: 'Simple, while there is one caller.' })
    const first = decisionsAbout(m, 'svc1')[0]!

    m = supersedeDecision(m, first.id, { statement: 'Queue the fulfilment instead.', context: 'The lunchtime peak drops calls.' })
    const all = m.decisions ?? []
    expect(all).toHaveLength(2)
    expect(all.find((one) => one.id === first.id)?.status).toBe('superseded')
    expect(all.find((one) => one.id === first.id)?.statement).toBe('Call fulfilment directly.')
    const successor = all.find((one) => one.id !== first.id)!
    expect(successor.status).toBe('accepted')
    expect(successor.supersedes).toBe(first.id)
  })

  it('renaming the block preserves the reference; removing it leaves the decision discoverable', () => {
    let m = model([node('svc1', 'service')])
    m = addDecision(m, 'svc1', { statement: 'Queue the fulfilment.' })
    const renamed = updateBlock(m, 'svc1', { name: 'Checkout API' })
    expect(renamed.decisions?.[0]?.target).toBe('svc1')

    const removed = removeElements(renamed, ['svc1'], [])
    expect(removed.decisions?.[0]?.statement).toBe('Queue the fulfilment.')
    expect(removed.decisions?.[0]?.target).toBe('svc1')
  })

  it('round-trips through parseModel; a file without decisions gains no key', async () => {
    let m = model([node('svc1', 'service'), node('db1', 'database')], [edge('svc1', 'db1')])
    m = addDecision(m, 'e1', { statement: 'SQL straight to the store; no API in front yet.' })
    m = addDecision(m, 'svc1', { statement: 'Queue the fulfilment.' })

    const parsed = await parseModel(JSON.parse(JSON.stringify(m)), [core])
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.model.decisions).toEqual(m.decisions)

    const plain = await parseModel(JSON.parse(JSON.stringify(model([node('svc1', 'service')]))), [core])
    expect(plain.ok).toBe(true)
    if (!plain.ok) return
    expect('decisions' in plain.model).toBe(false)
  })

  it('does not change what the review asks, or what was put aside', () => {
    let m = model([node('db1', 'database')], [], [])
    const before = model([node('db1', 'database')])
    m = addDecision(m, 'db1', { statement: 'Snapshots instead of continuous backups.' })
    m = { ...m, dismissed: [...m.dismissed] }

    expect(m.dismissed).toEqual(before.dismissed)
    expect(m.nodes).toEqual(before.nodes)
    expect(m.edges).toEqual(before.edges)
  })
})

// The review found the same fault here: a selector that filtered a fresh array on every read.
describe('the store reads of a decisions list', () => {
  it('selects the stored decisions, and filters them beside the render', () => {
    const [source] = Object.values(import.meta.glob<string>('./../panels/DecisionsSection.tsx', { eager: true, query: '?raw', import: 'default' }))

    expect(source).not.toMatch(/useDiagram\(\(state\) => decisionsAbout/)
    expect(source).toMatch(/useMemo\(\(\) => decisionsAbout\(/)
  })
})
