import { describe, expect, it } from 'vitest'
import { publishedTextOf } from '../io/compare.ts'
import { duplicateDiagram } from '../io/diagrams.ts'
import { bundleText } from '../io/importExport.ts'
import { parseDrawing } from '../io/parseDrawing.ts'
import { core } from '../packs/core/manifest.ts'
import { createRegistry } from '../packs/registry.ts'
import { emptyHistory, record, undo } from '../state/history.ts'
import { keptUndo, keepUndo, useUndoStorage } from '../state/undoKeeper.ts'
import { model, node, savedWith, stored } from '../testing/fixtures.ts'
import { copyOf, pasted } from './clipboard.ts'
import { extract } from './detail.ts'
import { addBlock, removeElements } from './ops.ts'
import { confirmResourceMatch, confirmResourceMatches, forgetResourceMatch, readResourceMatches, RESOURCE_MATCH_LIMIT } from './resourceMatches.ts'
import type { ResourceMatch } from './types.ts'
import { parseModel } from './validate.ts'

const drawing = model([node('orders', 'database'), node('billing', 'database')])
const confirmation: ResourceMatch = {
  source: 'registry', environment: 'prod', resourceId: '__proto__',
  block: 'orders', name: 'Orders database', observedAt: '2026-12-24T08:00:00Z', revision: 'export-42',
}

describe('saved resource confirmations', () => {
  it('keeps the saved bytes of a canonical diagram without the list', async () => {
    const text = bundleText([stored('main', 'Orders', [], { model: drawing })])
    const opened = await parseDrawing(text, createRegistry([]))
    if (!opened.ok) throw new Error(opened.errors.join('\n'))
    expect(opened.warnings).toEqual([])
    expect(bundleText([stored('main', 'Orders', [], { model: opened.model })])).toBe(text)
    expect(opened.model).not.toHaveProperty('resourceMatches')
  })

  it('keeps unknown fields through export, opening and duplication, even a literal __proto__ key', async () => {
    const extended = { ...confirmation, ['__proto__']: { marker: true }, future: ['v2'] }
    const confirmed = { ...drawing, resourceMatches: [extended] }
    const original = stored('main', 'Orders', [], { model: confirmed })
    const copy = duplicateDiagram(savedWith([original]), 'main', 'copy').copy
    const opened = await parseDrawing(bundleText([copy]), createRegistry([]))
    if (!opened.ok) throw new Error(opened.errors.join('\n'))
    expect(opened.warnings).toEqual([])
    const kept = opened.model.resourceMatches?.[0]
    expect(kept).toEqual(extended)
    expect(Object.hasOwn(kept!, '__proto__')).toBe(true)
    expect(Object.getPrototypeOf(kept)).toBe(Object.prototype)
    expect(publishedTextOf({ model: opened.model })).toBe(publishedTextOf({ model: confirmed }))
    expect(confirmResourceMatch(opened.model, confirmation)).toBe(opened.model)
  })

  it.each([
    ['source', 7], ['source', 'x'.repeat(257)],
    ['environment', ' '], ['environment', 'x'.repeat(257)],
    ['resourceId', undefined], ['resourceId', 'x'.repeat(1025)],
    ['block', null], ['block', 'x'.repeat(1025)],
    ['name', ''], ['name', 'x'.repeat(513)],
    ['observedAt', null], ['observedAt', '2026-12-24T08:00:00'], ['observedAt', '2026-12-24'],
    ['observedAt', '2026-02-30T08:00:00Z'], ['observedAt', `2026-12-24T08:00:00.${'0'.repeat(64)}Z`],
    ['revision', true], ['revision', ' '], ['revision', 'x'.repeat(257)],
  ])('leaves out an entry with an invalid %s (%j)', async (field, value) => {
    const opened = await parseModel({ ...drawing, resourceMatches: [{ ...confirmation, [field]: value }] }, [core])
    expect(opened).toMatchObject({ ok: true, warnings: [expect.stringContaining(`resourceMatches[0].${field}`)] })
    if (opened.ok) expect(opened.model).not.toHaveProperty('resourceMatches')
  })

  it('keeps an entry without the unknown fields that are too large or too deep to write', () => {
    let deep: unknown = 1
    for (let level = 0; level < 400; level += 1) deep = [deep]
    const nested = deep
    for (let level = 0; level < 100_000; level += 1) deep = [deep]
    const { matches, warnings } = readResourceMatches([{ ...confirmation, future: 'x'.repeat(1001) }, { ...confirmation, resourceId: 'deep', future: deep }, { ...confirmation, resourceId: 'nested', future: nested }])
    expect(matches).toEqual([confirmation, { ...confirmation, resourceId: 'deep' }, { ...confirmation, resourceId: 'nested' }])
    expect(warnings).toEqual([0, 1, 2].map((at) => expect.stringContaining(`resourceMatches[${at}]: fields`)))
  })

  it('checks the matches of a diagram that is written to a file without having been opened', () => {
    const unsafe = { ...confirmation, attributes: { password: 'secret-value' }, sensitive: ['password'] }
    const child = (id: string) => stored(id, id, [], { model: { ...drawing, resourceMatches: [unsafe] } })
    for (const text of [bundleText([child('one')]), bundleText([child('one'), child('two')])]) {
      expect(text).toContain(confirmation.resourceId)
      expect(text).not.toMatch(/secret-value|sensitive/)
    }
  })

  it.each([null, {}, 'list'])('leaves out a non-list with a warning (%j)', async (resourceMatches) => {
    const opened = await parseModel({ ...drawing, resourceMatches }, [core])
    expect(opened).toMatchObject({ ok: true, warnings: [expect.stringContaining('must be a list')] })
    if (opened.ok) expect(opened.model).not.toHaveProperty('resourceMatches')
  })

  it('leaves malformed entries out while keeping the other entries', async () => {
    const opened = await parseModel({ ...drawing, resourceMatches: [null, [], confirmation] }, [core])
    expect(opened).toMatchObject({ ok: true, model: { resourceMatches: [confirmation] }, warnings: [
      expect.stringContaining('resourceMatches[0]'), expect.stringContaining('resourceMatches[1]'),
    ] })
  })

  it('checks the list limit before choosing any confirmation', async () => {
    const atLimit = Array.from({ length: RESOURCE_MATCH_LIMIT }, (_, at) => ({ ...confirmation, resourceId: String(at) }))
    expect(await parseModel({ ...drawing, resourceMatches: atLimit }, [core])).toMatchObject({ ok: true, warnings: [], model: { resourceMatches: atLimit } })
    const over = await parseModel({ ...drawing, resourceMatches: [...atLimit, confirmation] }, [core])
    expect(over).toMatchObject({ ok: true, warnings: [expect.stringContaining(String(RESOURCE_MATCH_LIMIT))] })
    if (over.ok) {
      expect(over.model).not.toHaveProperty('resourceMatches')
      const full = { ...drawing, resourceMatches: atLimit }
      expect(confirmResourceMatch(full, confirmation)).toBe(full)
    }
  })

  it.each([confirmation, { ...confirmation, block: 'billing' }, { ...confirmation, name: null }])('leaves out both entries of a repeated identity', async (duplicate) => {
    const otherScope = { ...confirmation, environment: 'staging' }
    const opened = await parseModel({ ...drawing, resourceMatches: [confirmation, duplicate, otherScope] }, [core])
    expect(opened).toMatchObject({ ok: true, model: { resourceMatches: [otherScope] }, warnings: expect.arrayContaining([
      expect.stringContaining('conflicting confirmations'),
    ]) })
  })

  it('never keeps observation attributes and keeps valid future metadata', async () => {
    const opened = await parseModel({ ...drawing, resourceMatches: [{ ...confirmation, attributes: { key: 'secret' }, sensitive: ['key'], future: 2 }] }, [core])
    expect(opened).toMatchObject({ ok: true, warnings: [expect.stringContaining('attributes')] })
    if (opened.ok) expect(opened.model.resourceMatches).toEqual([{ ...confirmation, future: 2 }])
  })
})

describe('confirming and forgetting resource matches', () => {
  it('keeps a batch atomic when it would exceed the saved confirmation limit', () => {
    const resourceMatches = Array.from({ length: RESOURCE_MATCH_LIMIT - 1 }, (_, at) => ({ ...confirmation, resourceId: String(at) }))
    const nearlyFull = { ...drawing, resourceMatches }
    const next = { ...confirmation, resourceId: 'second' }
    expect(confirmResourceMatches(nearlyFull, [confirmation, next])).toBe(nearlyFull)
    expect(confirmResourceMatches(nearlyFull, [confirmation]).resourceMatches).toHaveLength(RESOURCE_MATCH_LIMIT)
    expect(confirmResourceMatches(drawing, [confirmation, { ...next, block: 'missing' }])).toBe(drawing)
  })

  it('replaces and adds in one batch, and keeps the order and the fields it does not know', () => {
    const other = { ...confirmation, resourceId: 'other' }
    const saved = { ...drawing, resourceMatches: [{ ...confirmation, extra: 'kept' }, other] }
    const renamed = { ...confirmation, name: 'Renamed' }
    const added = { ...confirmation, resourceId: 'added' }
    expect(confirmResourceMatches(saved, [renamed, added]).resourceMatches).toEqual([{ ...renamed, extra: 'kept' }, other, added])
    expect(confirmResourceMatches(saved, [confirmation, other])).toBe(saved)
  })

  it('changes only the list, replaces within a scope, and keeps other resources on the same block', () => {
    const observedResource = { ...confirmation, attributes: { key: 'secret' }, sensitive: ['key'] }
    const confirmed = confirmResourceMatch(drawing, observedResource)
    expect(confirmed.resourceMatches).toEqual([confirmation])
    expect(confirmed.nodes).toBe(drawing.nodes)
    expect(confirmed.layout).toBe(drawing.layout)
    expect(drawing).not.toHaveProperty('resourceMatches')
    expect(confirmResourceMatch(confirmed, { ...confirmation })).toBe(confirmed)
    expect(confirmResourceMatch(confirmed, { ...confirmation, block: 'missing' })).toBe(confirmed)
    expect(confirmResourceMatch(confirmed, { ...confirmation, name: '' })).toBe(confirmed)
    const second = { ...confirmation, resourceId: 'another' }
    const stage = { ...confirmation, environment: 'staging' }
    const otherSource = { ...confirmation, source: 'another' }
    const together = [second, stage, otherSource].reduce(confirmResourceMatch, confirmed)
    const replacement = { ...confirmation, block: 'billing', revision: undefined }
    expect(confirmResourceMatch(together, replacement).resourceMatches).toEqual([
      { source: confirmation.source, environment: confirmation.environment, resourceId: confirmation.resourceId, block: 'billing', name: confirmation.name, observedAt: confirmation.observedAt },
      second, stage, otherSource,
    ])
    expect(forgetResourceMatch(together, confirmation).resourceMatches).toEqual([second, stage, otherSource])
    expect(forgetResourceMatch(confirmed, stage)).toBe(confirmed)
    expect(forgetResourceMatch(confirmed, confirmation)).toEqual(drawing)
  })

  it('keeps valid confirmations in stored undo and checks old undo snapshots when opened', () => {
    const values = new Map<string, string>()
    useUndoStorage({ getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) })
    try {
      const confirmed = confirmResourceMatch(drawing, confirmation)
      const repeated = { ...confirmed, resourceMatches: [confirmation, confirmation] }
      keepUndo('orders', { past: [confirmed, repeated], future: [] }, drawing)
      expect(keptUndo('orders', drawing).past).toEqual([confirmed, drawing])
    } finally {
      useUndoStorage(null)
    }
  })

  it('keeps the confirmation when the block is removed and undo brings the block back', () => {
    const confirmed = confirmResourceMatch(drawing, confirmation)
    const removed = removeElements(confirmed, ['orders'], [])
    expect(removed.nodes.map(({ id }) => id)).toEqual(['billing'])
    expect(removed.resourceMatches).toEqual([confirmation])
    expect(undo(record(emptyHistory(), confirmed), removed)?.model).toBe(confirmed)
  })

  it('never gives the id of a removed block that was confirmed to a new one', () => {
    const added = addBlock(drawing, 'database', { x: 0, y: 0 }, [core])
    const { id } = added.nodes.at(-1)!
    const removed = removeElements(confirmResourceMatch(added, { ...confirmation, block: id }), [id], [])
    const again = addBlock(removed, 'database', { x: 0, y: 0 }, [core])
    expect(again.nodes.at(-1)!.id).not.toBe(id)
    expect(again.resourceMatches?.map(({ block }) => block)).toEqual([id])
  })

  it('stays with a block that is cut and pasted back, and not with a copy', () => {
    const confirmed = confirmResourceMatch(drawing, confirmation)
    const cut = copyOf(confirmed, ['orders'])
    const emptied = removeElements(confirmed, ['orders'], [])
    expect(pasted(cut, emptied, [core], undefined, true).nodeIds).toEqual(['orders'])
    expect(pasted(cut, emptied, [core]).nodeIds).not.toContain('orders')
  })

  it('moves with its block into a new detail diagram', () => {
    const both = confirmResourceMatch(confirmResourceMatch(drawing, confirmation), { ...confirmation, resourceId: 'two', block: 'billing' })
    const moved = extract(both, ['orders'], { id: 'inside', name: 'Inside' }, { id: 'main' }, [core])!
    expect(moved.detail.resourceMatches?.map(({ block }) => block)).toEqual(['orders'])
    expect(moved.parent.resourceMatches?.map(({ block }) => block)).toEqual(['billing'])
    const all = extract(confirmResourceMatch(drawing, confirmation), ['orders'], { id: 'inside', name: 'Inside' }, { id: 'main' }, [core])!
    expect(JSON.stringify(all.parent)).not.toContain('resourceMatches')
  })
})
