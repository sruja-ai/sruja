import { describe, expect, it } from 'vitest'
import { model, node, savedWith, stored, systemRecord } from '../testing/fixtures.ts'
import { DEFAULT_VIEWPORT } from './storage.ts'
import type { Saved, StoredDiagram } from './storage.ts'
import { duplicateDiagram, insideName, linkedDiagrams, openOf, rebasedBundle, reidentified, renameDiagram, storedDiagram, summariesOf, systemCopy, systemsCovering, unlinked, uniqueDiagramName, upsertDiagram, viewToShow, removeDiagram, withoutSystem } from './diagrams.ts'
import { treeProblems } from './systems.ts'

const orders: StoredDiagram = { id: 'd1', name: 'Orders', model: model([node('svc1', 'service')]), viewport: { x: 120, y: -40, zoom: 0.75 }, savedAt: 10, systemId: '', parent: null }
const lake: StoredDiagram = { id: 'd2', name: 'Data lake', model: model([node('db1', 'database')]), viewport: { x: 0, y: 0, zoom: 1 }, savedAt: 20, systemId: '', parent: null }
const empty: Saved = { version: 3, open: null, prefs: {}, diagrams: [], systems: {} }
const saved: Saved = { version: 3, open: 'd2', prefs: {}, diagrams: [orders, lake], systems: {} }

describe('the diagrams kept in this browser', () => {
  it('sums up what is there for a list', () => {
    expect(summariesOf(saved)).toEqual([
      { id: 'd1', name: 'Orders', savedAt: 10 },
      { id: 'd2', name: 'Data lake', savedAt: 20 },
    ])
    expect(summariesOf(empty)).toEqual([])
  })

  it('finds the one to open, or the first when none is marked', () => {
    expect(openOf(saved)?.id).toBe('d2')
    expect(openOf({ ...saved, open: null })?.id).toBe('d1')
    expect(openOf(empty)).toBeUndefined()
  })

  it('adds a diagram at the end, or replaces the one with the same id where it is, and marks it open', () => {
    const withOrders = upsertDiagram(empty, orders)
    expect(withOrders.diagrams.map((diagram) => diagram.id)).toEqual(['d1'])
    expect(withOrders.open).toBe('d1')

    const withLake = upsertDiagram(withOrders, lake)
    expect(withLake.diagrams.map((diagram) => diagram.id)).toEqual(['d1', 'd2'])
    expect(withLake.open).toBe('d2')

    // Saving the first one again does not move it to the end of the list.
    const moved = upsertDiagram(withLake, { ...orders, viewport: { x: 9, y: 9, zoom: 2 } })
    expect(moved.diagrams.map((diagram) => diagram.id)).toEqual(['d1', 'd2'])
    expect(moved.diagrams[0]?.viewport).toEqual({ x: 9, y: 9, zoom: 2 })
    expect(moved.open).toBe('d1')
  })

  it('renames one diagram and no other', () => {
    const next = renameDiagram(saved, 'd1', 'Orders, v2')
    expect(next.diagrams.map((diagram) => diagram.name)).toEqual(['Orders, v2', 'Data lake'])
    expect(renameDiagram(saved, 'd1', '  Orders  ').diagrams[0]?.name).toBe('Orders')
  })

  it('gives a copy its own id, the next free name, and the same content', () => {
    const { saved: next, copy } = duplicateDiagram(saved, 'd1', 'd3')

    expect(copy).toMatchObject({ id: 'd3', name: 'Orders (2)', model: orders.model, viewport: orders.viewport })
    expect(next.diagrams).toHaveLength(3)
    expect(next.open).toBe('d3')
    expect(duplicateDiagram(duplicateDiagram(saved, 'd1', 'd3').saved, 'd1', 'd4').copy.name).toBe('Orders (3)')
    expect(duplicateDiagram(saved, 'd1', 'd3').saved.diagrams[0]).toBe(orders)
  })

  it('says which one to open when one goes: the next in the list, or the one before', () => {
    const goneFirst = removeDiagram(saved, 'd1')
    expect(goneFirst.saved.diagrams.map((diagram) => diagram.id)).toEqual(['d2'])
    expect(goneFirst.saved.open).toBe('d2')

    const goneOpen = removeDiagram(saved, 'd2')
    expect(goneOpen.openNext?.id).toBe('d1')

    // Removing one that is not open changes nothing about what is open.
    const untouched = removeDiagram({ ...saved, open: 'd1' }, 'd2')
    expect(untouched.saved.open).toBe('d1')
    expect(untouched.openNext).toBeUndefined()
    expect(removeDiagram(removeDiagram(saved, 'd1').saved, 'd2').openNext).toBeUndefined()
  })

  it('makes a stored diagram of what is on screen', () => {
    const diagram = storedDiagram(orders.model, null, { id: 'd9', name: 'New' }, 5)
    expect(diagram).toEqual({ id: 'd9', name: 'New', model: orders.model, viewport: DEFAULT_VIEWPORT, savedAt: 5, systemId: '', parent: null })
  })

  it('has no view to reopen a diagram with until its view has been moved', () => {
    expect(viewToShow(orders)).toEqual({ x: 120, y: -40, zoom: 0.75 })
    expect(viewToShow(lake)).toBeNull()
  })

  it('finds a name that no other diagram has, whatever the casing', () => {
    expect(uniqueDiagramName(saved, 'Payments')).toBe('Payments')
    expect(uniqueDiagramName(saved, 'orders')).toBe('orders (2)')
    expect(uniqueDiagramName(saved, 'Data lake')).toBe('Data lake (2)')
    expect(uniqueDiagramName(saved, 'Orders', 'd1')).toBe('Orders')
    expect(uniqueDiagramName(saved, '   ')).toBe('Untitled diagram')
  })
})

describe('the systems a bundle carries', () => {
  it('carries only the systems the diagrams belong to, and not the rest of the browser', () => {
    const kept = systemsCovering(
      [{ ...orders, systemId: 's1', parent: null }],
      [
        systemRecord('s1', 'Orders system', 'd1'),
        systemRecord('s2', 'Chat system', 'zz'),
      ],
    )
    expect(kept.map((system) => system.id)).toEqual(['s1'])
  })
})

describe('diagrams that open one another', () => {
  // The detail is the inside of the lake's block; the detail keeps a stand-in that opens the lake.
  const withLinks: Saved = {
    ...saved,
    diagrams: [
      { ...orders, model: model([{ ...node('svc1', 'service'), opens: 'd2' }]) },
      { ...lake, model: model([{ ...node('ext1', 'externalSystem'), opens: 'd1' }, node('svc9', 'service')]), systemId: 's', parent: { diagramId: 'd1', blockId: 'svc1' } },
      { id: 'd3', name: 'Unrelated', model: model([node('svc3', 'service')]), viewport: DEFAULT_VIEWPORT, savedAt: 30, systemId: '', parent: null },
    ],
  }

  it('list a diagram with every diagram its blocks open, and what those open, starting with it', () => {
    expect(linkedDiagrams(withLinks, 'd1').map((diagram) => diagram.id)).toEqual(['d1', 'd2'])
    expect(linkedDiagrams(withLinks, 'd3').map((diagram) => diagram.id)).toEqual(['d3'])
    // A diagram that is named but not here is not listed, and does not stop the rest.
    expect(linkedDiagrams({ ...saved, diagrams: [{ ...orders, model: model([{ ...node('svc1', 'service'), opens: 'nowhere' }]) }] }, 'd1').map((d) => d.id)).toEqual(['d1'])
    expect(linkedDiagrams(empty, 'd1')).toEqual([])
  })

  it('carry a block’s named views, and everything beneath them, with the diagrams they open', () => {
    const withView: Saved = {
      ...saved,
      diagrams: [
        { ...orders, model: model([{ ...node('svc1', 'service'), views: [{ label: 'Deployment', diagram: 'd_step' }] }]) },
        { id: 'd_step', name: 'Deployed', model: model([node('pod1', 'service')]), viewport: DEFAULT_VIEWPORT, savedAt: 40, systemId: '', parent: { diagramId: 'd1', blockId: 'svc1' } },
        { id: 'd_deep', name: 'Pod detail', model: model([node('x', 'service')]), viewport: DEFAULT_VIEWPORT, savedAt: 50, systemId: '', parent: { diagramId: 'd_step', blockId: 'pod1' } },
      ],
    }

    expect(linkedDiagrams(withView, 'd1').map((diagram) => diagram.id)).toEqual(['d1', 'd_step', 'd_deep'])
  })

  it('carries a declared view that hangs in another branch, and everything beneath it', () => {
    const withView: Saved = {
      ...saved,
      diagrams: [
        { ...orders, model: model([{ ...node('svc1', 'service'), views: [{ label: 'Deployment', diagram: 'd_step' }] }]) },
        { ...lake, model: model([node('db1', 'database')]) },
        { id: 'd_step', name: 'Deployed', model: model([node('pod1', 'service')]), viewport: DEFAULT_VIEWPORT, savedAt: 40, systemId: '', parent: { diagramId: 'd2', blockId: 'db1' } },
        { id: 'd_deep', name: 'Pod detail', model: model([node('x', 'service')]), viewport: DEFAULT_VIEWPORT, savedAt: 50, systemId: '', parent: { diagramId: 'd_step', blockId: 'pod1' } },
      ],
    }

    // d2 is not opened by anything in d1, but the view d1 declares hangs there, so it travels too.
    expect(linkedDiagrams(withView, 'd1').map((diagram) => diagram.id)).toEqual(['d1', 'd_step', 'd_deep'])
  })

  /** The file a share or download of `from` would carry: linked, rebased, and read back as a save. */
  const exportOf = (whole: Saved, from: string): Saved => {
    const linked = linkedDiagrams(whole, from)
    const bundle = rebasedBundle(linked, systemsCovering(linked, Object.values(whole.systems)), whole.diagrams)
    return { version: 3, open: null, prefs: {}, diagrams: bundle.diagrams, systems: Object.fromEntries(bundle.systems.map((system) => [system.id, system])) }
  }

  it('names the implicit inside when a view comes to the same block', () => {
    const s1 = systemRecord('s1', 'Orders system', 'top')
    const top = stored('top', 'Top', [{ ...node('web', 'service'), opens: 'nested' }], { systemId: 's1' })
    const nested = stored('nested', 'Nested', [{ ...node('b', 'service'), views: [{ label: 'Deployment', diagram: 'deployed' }] }], { systemId: 's1', parent: { diagramId: 'top', blockId: 'web' } })
    const inner = stored('inner', 'Inner', [node('x', 'service')], { systemId: 's1', parent: { diagramId: 'nested', blockId: 'b' } })
    const deployed = stored('deployed', 'Deployed', [node('vm', 'service')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'web' } })
    const whole = savedWith([top, nested, inner, deployed], { systems: { s1 } })

    const out = exportOf(whole, 'nested')

    expect(out.diagrams.map((diagram) => diagram.id).sort()).toEqual(['deployed', 'inner', 'nested'])
    // b now holds its inside and the view: the inside is named, so rule 5 can tell them apart.
    expect(out.diagrams.find((diagram) => diagram.id === 'nested')?.model.nodes.find((one) => one.id === 'b')?.opens).toBe('inner')
    expect(treeProblems(out)).toEqual([])
  })

  it('hangs a nested diagram’s own system root from the block that names it as a view', () => {
    const s1 = systemRecord('s1', 'Payments', 'root')
    const root = stored('root', 'Root', [node('p', 'service')], { systemId: 's1' })
    const nested = stored('nested', 'Nested', [{ ...node('b', 'service'), views: [{ label: 'The system', diagram: 'root' }] }], { systemId: 's1', parent: { diagramId: 'root', blockId: 'p' } })
    const whole = savedWith([root, nested], { systems: { s1 } })

    const out = exportOf(whole, 'nested')

    expect(out.diagrams.map((diagram) => diagram.id).sort()).toEqual(['nested', 'root'])
    expect(out.diagrams.find((diagram) => diagram.id === 'root')?.parent).toEqual({ diagramId: 'nested', blockId: 'b' })
    expect(out.systems['s1']?.rootDiagramId).toBe('nested')
    expect(treeProblems(out)).toEqual([])
  })

  it('brings a view from another system into the exported one, with its subtree', () => {
    const s1 = systemRecord('s1', 'Payments', 'top')
    const s2 = systemRecord('s2', 'Platform', 'other')
    const top = stored('top', 'Top', [{ ...node('api', 'service'), opens: 'inside', views: [{ label: 'Shared lake', diagram: 'lake' }] }], { systemId: 's1' })
    const inside = stored('inside', 'Inside', [node('x', 'service')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'api' } })
    const other = stored('other', 'Other root', [node('db', 'database')], { systemId: 's2' })
    const lake = stored('lake', 'Lake', [node('bucket', 'service')], { systemId: 's2', parent: { diagramId: 'other', blockId: 'db' } })
    const whole = savedWith([top, inside, other, lake], { systems: { s1, s2 } })

    const out = exportOf(whole, 'top')

    expect(out.diagrams.map((diagram) => diagram.id)).toEqual(['top', 'inside', 'lake'])
    // The view joins the exported system, since a tree's child lives in its parent's.
    expect(out.diagrams.find((diagram) => diagram.id === 'lake')?.systemId).toBe('s1')
    expect(Object.keys(out.systems)).toEqual(['s1'])
    expect(treeProblems(out)).toEqual([])
  })

  it('keeps a deeper descendant under its own parent when a block names it as a view', () => {
    const s1 = systemRecord('s1', 'Orders system', 'top')
    const top = stored('top', 'Top', [{ ...node('root', 'service'), opens: 'mid' }], { systemId: 's1' })
    const mid = stored('mid', 'Mid', [{ ...node('b', 'service'), views: [{ label: 'Deep', diagram: 'deep' }] }], { systemId: 's1', parent: { diagramId: 'top', blockId: 'root' } })
    const a1 = stored('a1', 'A1', [node('p1', 'service')], { systemId: 's1', parent: { diagramId: 'mid', blockId: 'b' } })
    const a2 = stored('a2', 'A2', [{ ...node('p2', 'service'), opens: 'deep' }], { systemId: 's1', parent: { diagramId: 'a1', blockId: 'p1' } })
    const deep = stored('deep', 'Deep', [node('x', 'service')], { systemId: 's1', parent: { diagramId: 'a2', blockId: 'p2' } })
    const whole = savedWith([top, mid, a1, a2, deep], { systems: { s1 } })

    const out = exportOf(whole, 'mid')

    expect(out.diagrams.map((diagram) => diagram.id).sort()).toEqual(['a1', 'a2', 'deep', 'mid'])
    // The view is also a descendant: containment puts it under a2, and a2 still names it.
    expect(out.diagrams.find((diagram) => diagram.id === 'deep')?.parent).toEqual({ diagramId: 'a2', blockId: 'p2' })
    expect(out.diagrams.find((diagram) => diagram.id === 'a2')?.model.nodes.find((one) => one.id === 'p2')?.opens).toBe('deep')
    expect(treeProblems(out)).toEqual([])
  })

  it('keeps an ancestor’s inside and two views when the ancestor comes in as a view', () => {
    const s1 = systemRecord('s1', 'Payments', 'root')
    const root = stored('root', 'Root', [{ ...node('a', 'service'), opens: 'inside', views: [{ label: 'V1', diagram: 'v1' }, { label: 'V2', diagram: 'v2' }] }], { systemId: 's1' })
    const inside = stored('inside', 'Inside', [node('dblock', 'service')], { systemId: 's1', parent: { diagramId: 'root', blockId: 'a' } })
    const v1 = stored('v1', 'V1', [node('x', 'service')], { systemId: 's1', parent: { diagramId: 'root', blockId: 'a' } })
    const v2 = stored('v2', 'V2', [node('y', 'service')], { systemId: 's1', parent: { diagramId: 'root', blockId: 'a' } })
    const nested = stored('nested', 'Nested', [{ ...node('b', 'service'), views: [{ label: 'The system', diagram: 'root' }] }], { systemId: 's1', parent: { diagramId: 'inside', blockId: 'dblock' } })
    const whole = savedWith([root, inside, v1, v2, nested], { systems: { s1 } })

    const out = exportOf(whole, 'nested')

    // Nothing is reduced to the main diagram: the ancestor, its inside and both views all travel.
    expect(out.diagrams.map((diagram) => diagram.id).sort()).toEqual(['inside', 'nested', 'root', 'v1', 'v2'])
    expect(out.diagrams.find((diagram) => diagram.id === 'root')?.parent).toEqual({ diagramId: 'nested', blockId: 'b' })
    expect(treeProblems(out)).toEqual([])
  })

  it('keeps a view that an ancestor outside the slice declares, instead of reading it as an inside', () => {
    const s1 = systemRecord('s1', 'Payments', 'root')
    const root = stored('root', 'Root', [{ ...node('a', 'service'), opens: 'slice', views: [{ label: 'V1', diagram: 'v1' }, { label: 'V2', diagram: 'v2' }] }], { systemId: 's1' })
    const slice = stored('slice', 'Slice', [node('b', 'service')], { systemId: 's1', parent: { diagramId: 'root', blockId: 'a' } })
    const v1 = stored('v1', 'V1', [node('x', 'service')], { systemId: 's1', parent: { diagramId: 'slice', blockId: 'b' } })
    const v2 = stored('v2', 'V2', [node('y', 'service')], { systemId: 's1', parent: { diagramId: 'slice', blockId: 'b' } })
    const whole = savedWith([root, slice, v1, v2], { systems: { s1 } })

    const out = exportOf(whole, 'slice')

    expect(out.diagrams.map((diagram) => diagram.id).sort()).toEqual(['slice', 'v1', 'v2'])
    // Neither is made the inside: the block names both as views, as the original did.
    const b = out.diagrams.find((diagram) => diagram.id === 'slice')?.model.nodes.find((one) => one.id === 'b')
    expect(b?.opens).toBeUndefined()
    expect(b?.views?.map((view) => view.label).sort()).toEqual(['V1', 'V2'])
    expect(treeProblems(out)).toEqual([])
  })

  it('leaves a view with the block that declares it when that block is in the export', () => {
    const s1 = systemRecord('s1', 'Payments', 'top')
    const top = stored('top', 'Top', [node('x', 'service'), { ...node('y', 'service'), views: [{ label: 'Deployment', diagram: 'deployed' }] }], { systemId: 's1' })
    const deployed = stored('deployed', 'Deployed', [node('vm', 'service')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'x' } })
    const whole = savedWith([top, deployed], { systems: { s1 } })

    const out = exportOf(whole, 'top')

    const x = out.diagrams.find((diagram) => diagram.id === 'top')?.model.nodes.find((one) => one.id === 'x')
    const y = out.diagrams.find((diagram) => diagram.id === 'top')?.model.nodes.find((one) => one.id === 'y')
    // The view hangs from x but is declared by y: the export does not make x a second owner.
    expect(x?.views).toBeUndefined()
    expect(y?.views).toEqual([{ label: 'Deployment', diagram: 'deployed' }])
    expect(treeProblems(out)).toEqual([])
  })

  it('puts every exported member in the main system, whatever order it is read in', () => {
    const s1 = systemRecord('s1', 'Main', 'main')
    const s2 = systemRecord('s2', 'Two', 'twoRoot')
    const main = stored('main', 'Main', [{ ...node('b', 'service'), views: [{ label: 'V', diagram: 'v' }] }], { systemId: 's1' })
    const twoRoot = stored('twoRoot', 'Two root', [node('p', 'service')], { systemId: 's2' })
    const v = stored('v', 'V', [{ ...node('vb', 'service'), views: [{ label: 'W', diagram: 'w' }] }], { systemId: 's2', parent: { diagramId: 'twoRoot', blockId: 'p' } })
    const w = stored('w', 'W', [node('x', 'service')], { systemId: 's2', parent: { diagramId: 'v', blockId: 'vb' } })
    const whole = savedWith([main, twoRoot, v, w], { systems: { s1, s2 } })

    const out = exportOf(whole, 'main')

    expect(out.diagrams.map((diagram) => diagram.id)).toEqual(['main', 'v', 'w'])
    expect(out.diagrams.every((diagram) => diagram.systemId === 's1')).toBe(true)
    expect(Object.keys(out.systems)).toEqual(['s1'])
    expect(treeProblems(out)).toEqual([])
  })

  it('hangs an exported view from the block that names it when its parent is outside the bundle, and the tree still stands', () => {
    const s1 = systemRecord('s1', 'Orders system', 'd1')
    const top: StoredDiagram = { ...orders, id: 'd1', name: 'Top', systemId: 's1', parent: null, model: model([node('svc1', 'service')]) }
    const mid: StoredDiagram = { ...orders, id: 'd2', name: 'Nested', systemId: 's1', parent: { diagramId: 'd1', blockId: 'svc1' }, model: model([{ ...node('api', 'service'), views: [{ label: 'Deployment', diagram: 'd3' }] }]) }
    const view: StoredDiagram = { ...orders, id: 'd3', name: 'Deployed', systemId: 's1', parent: { diagramId: 'd1', blockId: 'svc1' }, model: model([node('pod1', 'service')]) }
    const deep: StoredDiagram = { ...orders, id: 'd4', name: 'Pod detail', systemId: 's1', parent: { diagramId: 'd3', blockId: 'pod1' }, model: model([node('x', 'service')]) }
    const whole = savedWith([top, mid, view, deep], { systems: { s1 } })

    // Share the nested diagram: its cross-branch view comes along, but the parent it hangs from does not.
    const linked = linkedDiagrams(whole, 'd2')
    const bundle = rebasedBundle(linked, systemsCovering(linked, Object.values(whole.systems)))
    const exported: Saved = { version: 3, open: null, prefs: {}, diagrams: bundle.diagrams, systems: Object.fromEntries(bundle.systems.map((system) => [system.id, system])) }

    expect(exported.diagrams.map((diagram) => diagram.id)).toEqual(['d2', 'd3', 'd4'])
    expect(exported.diagrams.find((diagram) => diagram.id === 'd3')?.parent).toEqual({ diagramId: 'd2', blockId: 'api' })
    expect(treeProblems(exported)).toEqual([])
  })

  it('take away, from every other diagram, that a block opens the one removed', () => {
    const after = unlinked(withLinks, 'd1')

    expect(after.lost).toBe(1)
    expect(after.saved.diagrams[1]?.model.nodes[0]?.opens).toBeUndefined()
    // Nothing else about a diagram changes.
    expect(after.saved.diagrams[0]).toEqual(withLinks.diagrams[0])
    expect(after.saved.diagrams[2]).toEqual(withLinks.diagrams[2])
  })

  it('are left as they were when no block opens the diagram removed', () => {
    expect(unlinked(withLinks, 'd3')).toEqual({ saved: withLinks, lost: 0 })
  })

  it('take a removed diagram out of the named views of blocks, and leave their other views standing', () => {
    const withViews: Saved = {
      ...saved,
      diagrams: [
        { ...orders, model: model([{ ...node('svc1', 'service'), views: [{ label: 'From the lake', diagram: 'd2' }, { label: 'Unrelated', diagram: 'd3' }] }]) },
        lake,
        { ...withLinks.diagrams[2]!, model: model([{ ...node('svc3', 'service'), views: [{ label: 'Nowhere near', diagram: 'd1' }] }]) },
      ],
    }

    const after = unlinked(withViews, 'd2')

    expect(after.saved.diagrams[0]?.model.nodes[0]?.views).toEqual([{ label: 'Unrelated', diagram: 'd3' }])
    // A view elsewhere naming a diagram that stays is untouched.
    expect(after.saved.diagrams[2]?.model.nodes[0]?.views).toEqual([{ label: 'Nowhere near', diagram: 'd1' }])
  })

  it('drop the views key with the last view, the way every optional key goes', () => {
    const withViews: Saved = { ...saved, diagrams: [{ ...orders, model: model([{ ...node('svc1', 'service'), views: [{ label: 'From the lake', diagram: 'd2' }] }]) }, lake] }

    const after = unlinked(withViews, 'd2')

    expect(after.saved.diagrams[0]?.model.nodes[0]?.views).toBeUndefined()
  })

  it('give the same diagrams new ids, and have every block that opens one of them open its new id', () => {
    const [lake, detail] = reidentified([withLinks.diagrams[0]!, withLinks.diagrams[1]!], new Map([['d1', 'n1'], ['d2', 'n2']]))

    expect(lake?.id).toBe('n1')
    expect(lake?.model.nodes[0]?.opens).toBe('n2')
    expect(detail?.id).toBe('n2')
    expect(detail?.model.nodes[0]?.opens).toBe('n1')
    // One that opens a diagram that is not among them goes on naming it.
    expect(reidentified([withLinks.diagrams[0]!], new Map())[0]?.model.nodes[0]?.opens).toBe('d2')
  })

  it('have the named views of a block name the new id of the diagram they open', () => {
    const viewing: Saved = {
      ...saved,
      diagrams: [
        { ...orders, model: model([{ ...node('svc1', 'service'), views: [{ label: 'Deployment', diagram: 'd2' }, { label: 'Nowhere', diagram: 'd9' }] }]) },
        lake,
      ],
    }

    const [renamed] = reidentified([viewing.diagrams[0]!, viewing.diagrams[1]!], new Map([['d1', 'n1'], ['d2', 'n2']]))

    expect(renamed?.model.nodes[0]?.views).toEqual([{ label: 'Deployment', diagram: 'n2' }, { label: 'Nowhere', diagram: 'd9' }])
  })

  it("have the overview's chosen journeys name the new id of the diagram that records them", () => {
    const described = storedDiagram({ ...model([{ ...node('api', 'service'), opens: 'd2' }]) }, DEFAULT_VIEWPORT, { id: 'd1', name: 'Orders platform' })
    described.model.overview = { purpose: 'Moves orders.', journeys: [{ diagram: 'd2', flow: 'f1' }, { diagram: 'd9', flow: 'f2' }] }
    const [renamed] = reidentified([described], new Map([['d1', 'n1'], ['d2', 'n2']]))

    // The journey recorded in a diagram that came along names its new id; one recorded elsewhere
    // goes on naming it, and is dropped from the telling when it opens nothing.
    expect(renamed?.model.overview?.journeys).toEqual([{ diagram: 'n2', flow: 'f1' }, { diagram: 'd9', flow: 'f2' }])
    expect(renamed?.model.overview?.purpose).toBe('Moves orders.')
  })

    it('have every stand-in point at the new id of the diagram where its original is drawn', () => {
    const detail = {
      ...withLinks.diagrams[1]!,
      model: {
        ...withLinks.diagrams[1]!.model,
        nodes: [
          { id: 's1', type: 'service', name: 'Orders API', props: {}, opens: 'd1', standIn: { diagram: 'd1', block: 'svc1' } },
          { id: 's2', type: 'service', name: 'CRM', props: {}, opens: 'd1', standIn: true },
        ],
      },
    }
    const [, renamed] = reidentified([withLinks.diagrams[0]!, detail], new Map([['d1', 'n1'], ['d2', 'n2']]))

    expect(renamed?.model.nodes[0]?.standIn).toEqual({ diagram: 'n1', block: 'svc1' })
    // The old form names no original to point.
    expect(renamed?.model.nodes[1]?.standIn).toBe(true)
  })

  it('repoints cross-diagram steps in flows when diagrams get new ids', () => {
    const top = {
      ...withLinks.diagrams[0]!,
      model: {
        ...withLinks.diagrams[0]!.model,
        flows: [
          {
            id: 'f1',
            name: 'Across',
            steps: [
              { id: 's1', type: 'process' as const, caption: 'Into detail.', nodes: ['svc1'], into: true },
              {
                id: 's2',
                type: 'note' as const,
                caption: 'In detail.',
                diagram: 'd2',
                nodes: ['db1'],
                parallel: [{ id: 's3', type: 'note' as const, caption: 'Also there.', diagram: 'd2', nodes: ['db1'] }],
              },
            ],
          },
        ],
      },
    }
    const [renamed] = reidentified([top, withLinks.diagrams[1]!], new Map([['d1', 'n1'], ['d2', 'n2']]))

    expect(renamed?.model.flows?.[0]?.steps[1]?.diagram).toBe('n2')
    expect(renamed?.model.flows?.[0]?.steps[1]?.parallel?.[0]?.diagram).toBe('n2')
  })

  it('strips marks pointing at a removed diagram even when no block opened it', () => {
    const parent: StoredDiagram = {
      id: 'd1',
      name: 'Parent',
      model: {
        ...model([node('gw', 'service')]),
        flows: [
          {
            id: 'f1',
            name: 'Across',
            steps: [
              { id: 's1', type: 'message', caption: 'In child', diagram: 'd2', nodes: ['svc'], edge: 'svc->db', into: true },
            ],
          },
        ],
      },
      viewport: DEFAULT_VIEWPORT,
      savedAt: 10,
      systemId: '',
      parent: null,
    }

    const afterDelete = unlinked({ version: 3, open: 'd1', prefs: {}, diagrams: [parent], systems: {} }, 'd2')
    expect(afterDelete.lost).toBe(0)
    expect(afterDelete.saved.diagrams[0]?.model.flows?.[0]?.steps[0]).toEqual({
      id: 's1',
      type: 'message',
      caption: 'In child',
    })
  })
})

describe('the phase 3 moves', () => {
  // One system, "Payments", with a root and a two-deep subtree; another, "Chat", with a root alone.
  const payments = systemRecord('s1', 'Payments', 'r1')
  const chat = systemRecord('s2', 'Chat', 'r2')
  const root = stored('r1', 'Payments overview', [node('api', 'service')], { systemId: 's1' })
  const child = stored('c1', 'Payment API, inside', [node('auth', 'service')], { systemId: 's1', parent: { diagramId: 'r1', blockId: 'api' } })
  const grandchild = stored('c2', 'Authorization, inside', [node('scan', 'service')], { systemId: 's1', parent: { diagramId: 'c1', blockId: 'auth' } })
  const chatRoot = stored('r2', 'Chat overview', [node('bot', 'service')], { systemId: 's2' })
  const tree = savedWith([root, child, grandchild, chatRoot], { systems: { s1: payments, s2: chat } })

  it('names a child after its block', () => {
    expect(insideName('Payment API')).toBe('Payment API, inside')
    expect(insideName('  Ledger  ')).toBe('Ledger, inside')
    expect(insideName('')).toBe('Untitled block, inside')
  })

  it('takes a whole system away, and no other', () => {
    const gone = withoutSystem(tree, 's1')
    expect(gone).not.toBeNull()
    expect(gone!.removed.map((diagram) => diagram.id)).toEqual(['r1', 'c1', 'c2'])
    expect(gone!.system).toEqual(payments)
    expect(gone!.saved.diagrams.map((diagram) => diagram.id)).toEqual(['r2'])
    expect(gone!.saved.systems).toEqual({ s2: chat })
    expect(tree.diagrams.map((diagram) => diagram.id)).toEqual(['r1', 'c1', 'c2', 'r2'])
    expect(withoutSystem(tree, 'nope')).toBeNull()
  })

  it('copies a whole system under new ids', () => {
    const made = systemCopy(tree, 's1')
    expect(made).not.toBeNull()
    expect(made!.system.name).toBe('Payments (2)')
    expect(made!.system.rootDiagramId).not.toBe('r1')
    expect(made!.diagrams.map((diagram) => diagram.name)).toEqual(['Payments (2) overview', 'Payment API, inside', 'Authorization, inside'])
    const ids = new Set(made!.diagrams.map((diagram) => diagram.id))
    expect(ids.has('r1')).toBe(false)
    expect(ids.has('c1')).toBe(false)
    const copyRoot = made!.diagrams[0]!
    const copyChild = made!.diagrams[1]!
    expect(copyChild.systemId).toBe(made!.system.id)
    expect(copyChild.parent).toEqual({ diagramId: copyRoot.id, blockId: 'api' })
    // The tree it came from stands exactly as it was.
    expect(tree.diagrams.map((diagram) => diagram.id)).toEqual(['r1', 'c1', 'c2', 'r2'])
    expect(systemCopy(tree, 'nope')).toBeNull()
  })
})
