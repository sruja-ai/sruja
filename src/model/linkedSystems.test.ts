import { describe, expect, it } from 'vitest'
import { diffDesigns, summarizeChanges } from '../io/compare.ts'
import { clipboardText, readClipboard } from '../io/systemClipboard.ts'
import { core } from '../packs/core/manifest.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { copyOf, pasted } from './clipboard.ts'
import { nextId } from './defaults.ts'
import { extract } from './detail.ts'
import { linkedSystemOf, setLinkedSystem, withoutLinkedSystems } from './linkedSystems.ts'
import { removeElements } from './ops.ts'
import type { Model } from './types.ts'
import { parseModel } from './validate.ts'

const LINK = 'abcdefghijklmnop'
const OTHER = 'ponmlkjihgfedcba'
const drawing = () => model([node('svc1', 'service'), node('svc2', 'service'), node('grp1', 'group'), node('note1', 'note')], [edge('svc1', 'svc2', {}, 'e1')])
const linked = () => setLinkedSystem(drawing(), 'svc1', LINK)

async function reopened(raw: unknown) {
  const read = await parseModel(JSON.parse(JSON.stringify(raw)), [core])
  if (!read.ok) throw new Error(read.errors.join('; '))
  return read
}

describe('linking a block to a published system', () => {
  it('sets, changes and removes the link, and leaves the block itself as it was', () => {
    const before = drawing()
    const changed = setLinkedSystem(linked(), 'svc1', OTHER)
    expect(changed.linkedSystems).toEqual([{ block: 'svc1', link: OTHER }])
    expect(changed.nodes).toEqual(before.nodes)
    expect(setLinkedSystem(changed, 'svc1', null)).toEqual(before)
  })

  it('refuses an id the share service does not give, a group, a note and a block that is gone', () => {
    const before = drawing()
    expect(setLinkedSystem(before, 'svc1', 'https://sruja.ai')).toBe(before)
    for (const id of ['grp1', 'note1', 'gone']) expect(setLinkedSystem(before, id, LINK)).toBe(before)
    const same = linked()
    expect(setLinkedSystem(same, 'svc1', LINK)).toBe(same)
  })
})

describe('reading the saved links', () => {
  it('opens a diagram without any exactly as before, and keeps the ones there are', async () => {
    const old = await reopened(drawing())
    expect(old.model).not.toHaveProperty('linkedSystems')
    expect(old.warnings).toEqual([])
    const read = await reopened(linked())
    expect(read.model.linkedSystems).toEqual([{ block: 'svc1', link: LINK }])
    expect(read.warnings).toEqual([])
  })

  it('leaves out what does not fit with a warning that never quotes it, and still opens the diagram', async () => {
    const secret = 'https://private.example/x'
    const entries = [{ block: 'svc1', link: LINK, title: secret }, { block: 'svc1', link: OTHER }, { block: 'svc2', link: secret }, { block: 'gone', link: LINK }, { block: 'grp1', link: LINK }, null]
    const read = await reopened({ ...drawing(), linkedSystems: entries })
    expect(read.model.linkedSystems).toEqual([{ block: 'svc1', link: LINK }])
    expect(read.warnings).toHaveLength(5)
    expect(JSON.stringify(read)).not.toContain(secret)

    const wrong = await reopened({ ...drawing(), linkedSystems: 'no' })
    expect(wrong.model).not.toHaveProperty('linkedSystems')
    expect(wrong.warnings).toEqual(['linkedSystems: is not a list, so it is left out'])
  })

  it('reads a list kept in this browser without trusting it', () => {
    for (const linkedSystems of ['no', [null], [{ block: 'svc1', link: 3 }]] as unknown as Model['linkedSystems'][]) {
      expect(linkedSystemOf({ ...drawing(), linkedSystems }, 'svc1')).toBeUndefined()
    }
  })
})

describe('what happens to the block happens to its link', () => {
  it('goes when the block is deleted', () => {
    expect(removeElements(linked(), ['svc1'], [])).not.toHaveProperty('linkedSystems')
    expect(removeElements(linked(), ['svc2'], []).linkedSystems).toEqual([{ block: 'svc1', link: LINK }])
  })

  it('is not taken over by a new block when an older version deleted the block and kept the link', () => {
    const before = linked()
    expect(nextId({ ...before, nodes: before.nodes.slice(1), edges: [] }, 'svc')).toBe('svc3')
  })

  it('is copied through the clipboard, and comes back with a cut', () => {
    const before = linked()
    const copied = readClipboard(clipboardText(copyOf(before, ['svc1'])))!
    const twice = pasted(copied, before, [core])
    expect(twice.model.linkedSystems).toEqual([{ block: 'svc1', link: LINK }, { block: twice.nodeIds[0], link: LINK }])
    const back = pasted(copied, removeElements(before, ['svc1'], []), [core], undefined, true)
    expect(back.model.linkedSystems).toEqual([{ block: 'svc1', link: LINK }])
    expect(pasted(copyOf(before, ['svc2']), before, [core]).model.linkedSystems).toEqual(before.linkedSystems)
  })

  it('moves with the block to a diagram of its own', () => {
    const both = setLinkedSystem(linked(), 'svc2', OTHER)
    const moved = extract(both, ['svc1'], { id: 'd2', name: 'Inside' }, { id: 'd1' }, [core])!
    expect(moved.detail.linkedSystems).toEqual([{ block: 'svc1', link: LINK }])
    expect(moved.parent.linkedSystems).toEqual([{ block: 'svc2', link: OTHER }])
  })
})

it('counts a changed link as a change, without giving its id', () => {
  const diff = diffDesigns(drawing(), linked())
  expect(diff.linkedSystemsChanged.map(({ id }) => id)).toEqual(['svc1'])
  expect(summarizeChanges(diff, { added: [], settled: [] } as unknown as Parameters<typeof summarizeChanges>[1], (id) => id)).toEqual(['svc1: the published system it stands for'])
  expect(diffDesigns(linked(), linked()).linkedSystemsChanged).toEqual([])
})

it('takes every link out for a copy anyone can open', () => {
  expect(withoutLinkedSystems(linked())).toEqual(drawing())
  const plain = drawing()
  expect(withoutLinkedSystems(plain)).toBe(plain)
})

it('keeps only scoped IDs, reports scope changes and strips them from anonymous copies', async () => {
  const target = { diagram: 'payments', block: 'api' }
  const scoped = setLinkedSystem(linked(), 'svc1', LINK, { ...target, ...{ name: 'Secret' } })
  expect((await reopened(scoped)).model.linkedSystems).toEqual([{ block: 'svc1', link: LINK, target }])
  expect(setLinkedSystem(scoped, 'svc1', LINK, target)).toBe(scoped)
  expect(setLinkedSystem(scoped, 'svc1', LINK)).toEqual(linked())
  expect(diffDesigns(linked(), scoped).linkedSystemsChanged).toHaveLength(1)
  const copy = pasted(readClipboard(clipboardText(copyOf(scoped, ['svc1'])))!, scoped, [core])
  expect(copy.model.linkedSystems?.[1]?.target).toEqual(target)
  expect(withoutLinkedSystems(scoped)).toEqual(drawing())
  expect(setLinkedSystem(scoped, 'svc1', LINK, { block: '../bad' })).toBe(scoped)
})
