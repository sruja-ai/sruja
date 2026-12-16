import { describe, expect, it } from 'vitest'
import { node, stored } from '../testing/fixtures.ts'
import { createdOf, migrateToSystems, resolveOpens } from './migrate.ts'
import { treeProblems } from './systems.ts'
import type { SavedV2 } from './storage.ts'

/** A save as it was kept before systems: diagrams that know nothing of systems, with opens links between them. */
const savedV2 = (diagrams: ReturnType<typeof stored>[], open: string | null = diagrams[0]?.id ?? null): SavedV2 => ({
  version: 2,
  open,
  prefs: { theme: 'dark' },
  diagrams,
})

const link = (id: string, type: string, opens: string): ReturnType<typeof node> => ({ ...node(id, type), opens })

describe('which opens links survive', () => {
  it('keeps a link whose target is kept, and drops one that points at nothing', () => {
    const diagrams = [stored('a', 'A', [link('x', 'service', 'b')]), stored('b', 'B', [link('y', 'service', 'ghost')])]

    const { parentByDiagram, dropped } = resolveOpens(diagrams)

    expect(parentByDiagram.get('b')).toEqual({ diagramId: 'a', blockId: 'x' })
    expect(parentByDiagram.has('a')).toBe(false)
    expect(dropped).toEqual([{ from: 'b', fromName: 'B', block: 'y', to: 'ghost', toName: 'ghost', reason: 'missing-target' }])
  })

  it('drops a block that opens its own diagram', () => {
    const diagrams = [stored('s', 'S', [link('x', 'service', 's')])]

    const { parentByDiagram, dropped } = resolveOpens(diagrams)

    expect(parentByDiagram.size).toBe(0)
    expect(dropped).toEqual([{ from: 's', fromName: 'S', block: 'x', to: 's', toName: 'S', reason: 'self-link' }])
  })

  it('gives one diagram to the earliest maker when two blocks open it, and drops the rest', () => {
    const early = stored('early', 'Early', [link('b1', 'service', 'z')], { savedAt: 1 })
    const late = stored('late', 'Late', [link('b2', 'service', 'z')], { savedAt: 2 })
    const z = stored('z', 'Z', [node('b3', 'service')])

    const { parentByDiagram, dropped } = resolveOpens([late, early, z])

    expect(parentByDiagram.get('z')).toEqual({ diagramId: 'early', blockId: 'b1' })
    expect(dropped).toEqual([{ from: 'late', fromName: 'Late', block: 'b2', to: 'z', toName: 'Z', reason: 'duplicate-parent' }])
  })

  it('breaks a circle by dropping the closing edge whose source was made last', () => {
    const a = stored('a', 'A', [link('x', 'service', 'b')], { savedAt: 1 })
    const b = stored('b', 'B', [link('y', 'service', 'a')], { savedAt: 2 })

    const { parentByDiagram, dropped } = resolveOpens([a, b])

    // A opens B and B opens A: A was made first, so B's edge back is the one that goes.
    expect(parentByDiagram.get('b')).toEqual({ diagramId: 'a', blockId: 'x' })
    expect(parentByDiagram.has('a')).toBe(false)
    expect(dropped).toEqual([{ from: 'b', fromName: 'B', block: 'y', to: 'a', toName: 'A', reason: 'cycle' }])
  })

  it('says when each diagram was made: the time in its id when it carries one, else its last save, else nothing', () => {
    const stamped = `d${(1.7e12).toString(36)}abcde`
    const diagrams = [stored(stamped, 'New', []), stored('old', 'Old', [], { savedAt: 1234 }), stored('noer', 'Never saved', [], { savedAt: 0 })]

    expect(createdOf(stamped, diagrams)).toBe(1.7e12)
    expect(createdOf('old', diagrams)).toBe(1234)
    expect(createdOf('noer', diagrams)).toBe(0)
    expect(createdOf('ghost', diagrams)).toBe(0)
  })
})

describe('the migration into systems', () => {
  it('turns a chain of opens into one system: the top on top, the rest hanging from the block that opened them', () => {
    const a = stored('a', 'A', [link('x', 'service', 'b')])
    const b = stored('b', 'B', [link('y', 'service', 'c')])
    const c = stored('c', 'C', [node('z', 'service')])

    const { saved, report } = migrateToSystems(savedV2([a, b, c]))

    expect(treeProblems(saved)).toEqual([])
    expect(Object.keys(saved.systems)).toEqual(['a'])
    expect(saved.systems['a']).toMatchObject({ id: 'a', name: 'A', rootDiagramId: 'a' })
    expect(saved.diagrams.find((d) => d.id === 'a')).toMatchObject({ systemId: 'a', parent: null })
    expect(saved.diagrams.find((d) => d.id === 'b')).toMatchObject({ systemId: 'a', parent: { diagramId: 'a', blockId: 'x' } })
    expect(saved.diagrams.find((d) => d.id === 'c')).toMatchObject({ systemId: 'a', parent: { diagramId: 'b', blockId: 'y' } })
    expect(report.systems).toEqual([{ id: 'a', name: 'A', diagramCount: 3 }])
    expect(report.standalone).toEqual([])
    expect(report.dropped).toEqual([])
  })

  it('keeps the old opens field beside the new parents, so recorded scenario steps still find their way in', () => {
    const a = stored('a', 'A', [link('x', 'service', 'b')])
    const b = stored('b', 'B', [node('y', 'service')])

    const { saved } = migrateToSystems(savedV2([a, b]))

    expect(saved.diagrams.find((one) => one.id === 'a')?.model.nodes[0]?.opens).toBe('b')
  })

  it('gives a diagram that opens nothing a system of its own, and says so in the report', () => {
    const lone = stored('lone', 'Lone drawing', [node('x', 'service')])

    const { saved, report } = migrateToSystems(savedV2([lone]))

    expect(treeProblems(saved)).toEqual([])
    expect(saved.systems['lone']).toMatchObject({ id: 'lone', name: 'Lone drawing', rootDiagramId: 'lone' })
    expect(report.systems).toEqual([{ id: 'lone', name: 'Lone drawing', diagramCount: 1 }])
    expect(report.standalone).toEqual([{ id: 'lone', name: 'Lone drawing' }])
  })

  it('keeps every diagram, whatever the links between them were', () => {
    const chain = [stored('a', 'A', [link('x', 'service', 'b')]), stored('b', 'B', [link('y', 'service', 'c')]), stored('c', 'C', [node('z', 'service')])]
    const missing = stored('m', 'Missing target', [link('mx', 'service', 'ghost')])
    const early = stored('early', 'Early', [link('b1', 'service', 'z2')], { savedAt: 1 })
    const late = stored('late', 'Late', [link('b2', 'service', 'z2')], { savedAt: 2 })
    const z2 = stored('z2', 'Twice opened', [node('b3', 'service')])
    const self = stored('s', 'Opens itself', [link('sx', 'service', 's')])
    const lone = stored('lone', 'Lone', [node('lx', 'service')])
    const previous = savedV2([...chain, missing, early, late, z2, self, lone])

    const { saved, report } = migrateToSystems(previous)

    expect(saved.diagrams.length).toBe(previous.diagrams.length)
    expect(treeProblems(saved)).toEqual([])
    expect(saved.diagrams.every((diagram) => saved.systems[diagram.systemId] !== undefined)).toBe(true)
    // The twice-opened diagram belongs to the maker made first; the other maker, its link gone, stands alone.
    expect(report.systems.map((one) => one.diagramCount).sort()).toEqual([1, 1, 1, 1, 2, 3])
    expect(report.dropped.map((one) => one.reason).sort()).toEqual(['duplicate-parent', 'missing-target', 'self-link'])
  })

  it('turns two chains joined by one link into one system of all four diagrams', () => {
    const a = stored('a', 'A', [link('x', 'service', 'b')])
    const b = stored('b', 'B', [link('y', 'service', 'c')])
    const c = stored('c', 'C', [link('w', 'service', 'd')])
    const d = stored('d', 'D', [node('z', 'service')])

    const { saved, report } = migrateToSystems(savedV2([a, b, c, d]))

    expect(treeProblems(saved)).toEqual([])
    expect(report.systems).toEqual([{ id: 'a', name: 'A', diagramCount: 4 }])
    expect(saved.diagrams.every((diagram) => diagram.systemId === 'a')).toBe(true)
    expect(saved.diagrams.find((one) => one.id === 'd')).toMatchObject({ parent: { diagramId: 'c', blockId: 'w' } })
  })

  it('gives a child the same name as its parent only once per system', () => {
    const lake = stored('lake', 'Lake', [link('x', 'service', 'inner')])
    const inner = stored('inner', 'Lake', [node('y', 'service')])

    const { saved } = migrateToSystems(savedV2([lake, inner]))

    expect(treeProblems(saved)).toEqual([])
    expect(saved.diagrams.find((one) => one.id === 'inner')?.name).toBe('Lake (2)')
  })

  it('names a system after its root, and lets two systems share a name', () => {
    const first = stored('first', 'Lake', [node('x', 'service')])
    const second = stored('second', 'Lake', [node('y', 'service')])

    const { saved, report } = migrateToSystems(savedV2([first, second]))

    expect(treeProblems(saved)).toEqual([])
    expect(Object.values(saved.systems).map((one) => one.name)).toEqual(['Lake', 'Lake'])
    expect(report.standalone.map((one) => one.id)).toEqual(['first', 'second'])
  })

  it('gives the same answer when the same store is migrated twice', () => {
    const previous = savedV2([
      stored('a', 'A', [link('x', 'service', 'b')]),
      stored('b', 'B', [link('y', 'service', 'ghost')]),
      stored('c', 'C', [node('z', 'service')], { savedAt: 5 }),
    ])

    const first = migrateToSystems(previous)
    const second = migrateToSystems(previous)

    expect(first).toEqual(second)
  })

  it('carries over which diagram was open, the preferences, the way back, and says which system that was', () => {
    const a = stored('a', 'A', [link('x', 'service', 'b')])
    const b = stored('b', 'B', [node('y', 'service')])
    const trail = [{ diagram: 'a', name: 'A', block: 'x' }]

    const { saved } = migrateToSystems({ ...savedV2([a, b], 'b'), trail })

    expect(saved.open).toBe('b')
    expect(saved.lastOpenedSystemId).toBe('a')
    expect(saved.prefs).toEqual({ theme: 'dark' })
    expect(saved.trail).toEqual(trail)
  })

  it('opens the first diagram when the one marked open is not kept, and says which system that one is in', () => {
    const a = stored('a', 'A', [node('x', 'service')])

    const { saved } = migrateToSystems(savedV2([a], 'ghost'))

    expect(saved.open).toBe('a')
    expect(saved.lastOpenedSystemId).toBe('a')
  })
})
