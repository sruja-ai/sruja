import { describe, expect, it } from 'vitest'
import system from '../../architecture/system.json?raw'
import { packRegistry } from '../packs/appRegistry.ts'
import { parseDrawing } from './parseDrawing.ts'
import { decodePlan, encodePlan, maxPlanBytes, retainRevisions, type PlanBundle } from './planBundle.ts'
import { draftRevision } from './proposedChange.ts'

async function example(): Promise<PlanBundle> {
  const result = await parseDrawing(system, packRegistry)
  if (!result.ok) throw new Error(result.errors.join(', '))
  const current = { name: result.name, model: result.model }
  const target = { name: 'Proposed design', model: structuredClone(result.model) }
  target.model.nodes[0]!.name += ' renamed'
  const revisions = { current: await draftRevision(current.model), target: await draftRevision(target.model) }
  const item = { key: 'rename', item: 'Rename', status: 'Planned' }
  return { current, target, history: [
    { id: 'latest', at: 2000, ...revisions, items: [item] },
    { id: 'initial', at: 1000, ...revisions, items: [{ ...item, status: '' }] },
  ] }
}

describe('account plan bundles', () => {
  it('round-trips Sruja with exact revisions and history while leaving Library fields behind', async () => {
    const bundle = await example()
    const current = { ...bundle.current, id: 'private', link: 'secret' }
    const text = await encodePlan({ ...bundle, current })
    expect(await decodePlan(text)).toEqual(bundle)
  })

  it('rejects unsupported formats, unexpected metadata and ambiguous or invalid histories', async () => {
    const bundle = await example()
    const entry = bundle.history[0]!
    for (const patch of [
      { version: 2 }, { owner: 'who' }, { current: { ...bundle.current, link: 'secret' } },
      { current: { ...bundle.current, name: 'bad\u0000name' } },
      { history: [] }, { history: [entry, entry] }, { history: [{ ...entry, account: 'who' }] },
      { history: [{ ...entry, items: [{ ...entry.items[0], status: 'Verified' }] }] },
      { history: [{ ...entry, items: [{ ...entry.items[0], editWord: 'secret' }] }] },
      { history: [{ ...entry, current: entry.target }] }, { history: [{ ...entry, target: entry.current }] },
    ]) await expect(decodePlan(JSON.stringify({ version: 1, ...bundle, ...patch }))).rejects.toThrow()
  })

  it('rejects a broken diagram even if its hash matches and the file reader could repair it', async () => {
    const bundle = await example()
    bundle.target.model.edges[0]!.to = 'nonexistent'
    bundle.history[0]!.target = await draftRevision(bundle.target.model)
    await expect(encodePlan(bundle)).rejects.toThrow(/changing a diagram/)
  })

  it('limits UTF-8 bytes before parsing', async () => {
    await expect(decodePlan('€'.repeat(240_000))).rejects.toThrow(/too large/)
  })
})

async function revise(previous: PlanBundle, id: string) {
  const target = structuredClone(previous.target)
  target.model.nodes[0]!.name += id
  const entry = { ...structuredClone(previous.history[0]!), id, target: await draftRevision(target.model) }
  return retainRevisions({ current: previous.current, target, history: [entry, ...previous.history] }, previous)
}

describe('recoverable account drawings', () => {
  it('keeps v1 for status changes and captures both exact drawings when a design changes', async () => {
    const first = await example()
    const original = await encodePlan(first)
    expect(JSON.parse(original).version).toBe(1)
    const status = { ...first.history[0]!, id: 'new-status' }
    const second = retainRevisions({ ...first, history: [status, ...first.history] }, first)
    expect(second.revisions).toBeUndefined()
    const current = { ...second.current, id: 'private', link: 'secret' }
    const edited = await revise({ ...second, current }, 'edit')
    expect(edited.revisions).toEqual([{ id: status.id, current: first.current, target: first.target }])
    const text = await encodePlan(edited)
    expect(JSON.parse(text).version).toBe(2)
    expect(await decodePlan(text)).toEqual({ ...edited, current: second.current })
    expect(await encodePlan(first)).toBe(original)
  })

  it('keeps the five newest distinct earlier designs and preserves all progress history', async () => {
    let plan = await example()
    for (let i = 1; i <= 7; i++) plan = await revise(plan, String(i))
    expect(plan.revisions?.map(pair => pair.id)).toEqual(['6', '5', '4', '3', '2'])
    expect(plan.history).toHaveLength(9)
    const pair = plan.revisions![2]!
    const restored = { ...plan.history.find(row => row.id === pair.id)!, id: 'restored' }
    const next = retainRevisions({
      current: pair.current, target: pair.target, history: [restored, ...plan.history],
    }, plan)
    expect(next.revisions?.map(row => row.id)).toEqual(['7', '6', '5', '3', '2'])
    expect(await decodePlan(await encodePlan(next))).toEqual(next)
  })

  it('budgets exact UTF-8 bytes including the envelope without silently trimming on encode', async () => {
    const plan = await revise(await revise(await example(), 'edit'), 'edit2')
    const remaining = maxPlanBytes - new TextEncoder().encode(await encodePlan(plan)).length
    const chunk = plan.history.length * 3
    for (const row of plan.history) row.items[0]!.item += '€'.repeat(Math.floor(remaining / chunk))
    const items = plan.history[0]!.items
    items[0]!.item += 'x'.repeat(remaining % chunk)
    expect(retainRevisions(plan).revisions).toHaveLength(2)
    expect(new TextEncoder().encode(await encodePlan(plan))).toHaveLength(maxPlanBytes)
    items[0]!.item += '!'
    await expect(encodePlan(plan)).rejects.toThrow(/too large/)
    expect(retainRevisions(plan).revisions?.map(row => row.id)).toEqual(['edit'])
    expect(plan.revisions).toHaveLength(2)
  })

  it('rejects malformed, duplicate, unrelated and mismatched recovery copies', async () => {
    const plan = await revise(await example(), 'edited')
    const pair = plan.revisions![0]!
    for (const revisions of [
      [], [pair, pair], [pair, { ...pair, id: 'initial' }], Array(6).fill(pair),
      [{ ...pair, id: 'unknown' }], [{ ...pair, id: 'edited' }],
      [{ ...pair, link: 'secret' }], [{ ...pair, current: { ...pair.current, owner: 'secret' } }],
      [{ ...pair, current: pair.target }], [{ ...pair, target: plan.target }],
    ]) await expect(decodePlan(JSON.stringify({ version: 2, ...plan, revisions }))).rejects.toThrow()
    await expect(decodePlan(JSON.stringify({ version: 1, ...plan }))).rejects.toThrow()
  })
})
