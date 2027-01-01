import { describe, expect, it } from 'vitest'
import system from '../../architecture/system.json?raw'
import { packRegistry } from '../packs/appRegistry.ts'
import { parseDrawing } from './parseDrawing.ts'
import { decodePlan, encodePlan, type PlanBundle } from './planBundle.ts'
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
