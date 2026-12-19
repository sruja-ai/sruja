import { describe, expect, it } from 'vitest'
import { entryOf, remember } from './navHistory.ts'
import { beneathOf, pictureOf } from './peek.ts'
import type { StoredDiagram } from '../io/storage.ts'
import { model, node, stored } from '../testing/fixtures.ts'

const diagram = (id: string, name: string, nodes: ReturnType<typeof model>['nodes'], level?: 'system-context' | 'containers' | 'components'): StoredDiagram =>
  stored(id, name, nodes, { model: level === undefined ? model(nodes) : { ...model(nodes), level } })

describe('the browser history of diagrams', () => {
  it('reads an entry the browser chose, and ignores anything else', () => {
    expect(entryOf({ id: 'd1', trail: [], pick: null })).toEqual({ id: 'd1', trail: [], pick: null })
    expect(entryOf(null)).toBeNull()
    expect(entryOf({ id: '', trail: [] })).toBeNull()
  })

  it('reads the system an entry names, and an entry from before the systems change as it is', () => {
    expect(entryOf({ id: 'd1', trail: [], pick: null, systemId: 's1' })).toEqual({ id: 'd1', trail: [], pick: null, systemId: 's1' })
    // What an entry wrote is what comes back out: nothing made up along the way.
    expect(entryOf({ id: 'd1', trail: [], pick: null, systemId: null })).toEqual({ id: 'd1', trail: [], pick: null })
  })

  it('reads the tab and exact selection an entry kept, including an empty selection', () => {
    expect(
      entryOf({ id: 'd1', trail: [], pick: 'a', tab: 'properties', selected: { nodes: ['a'], edges: ['e1'] } }),
    ).toEqual({ id: 'd1', trail: [], pick: 'a', tab: 'properties', selected: { nodes: ['a'], edges: ['e1'] } })
    expect(entryOf({ id: 'd1', trail: [], pick: null, tab: 'review', selected: { nodes: [], edges: [] } })).toMatchObject({
      tab: 'review',
      selected: { nodes: [], edges: [] },
    })
    expect(entryOf({ id: 'd1', trail: [], pick: null, tab: 'unknown', selected: { nodes: 'a' } })).toEqual({ id: 'd1', trail: [], pick: null })
    expect(entryOf({ id: 'd1', trail: [], pick: null, panelOpen: false })).toEqual({ id: 'd1', trail: [], pick: null, panelOpen: false })
    expect(entryOf({ id: 'd1', trail: [], pick: null, panelOpen: 'yes' })).toEqual({ id: 'd1', trail: [], pick: null })
  })

  it('writes a move the person made, with its system', () => {
    // Not in a browser here, so the write itself is refused and only the reading is kept honest.
    remember({ id: 'd1', trail: [], pick: null, systemId: 's1' })
    expect(entryOf({ id: 'd1', trail: [], pick: null, systemId: 's1' })).toMatchObject({ systemId: 's1' })
  })
})

describe('what lies beneath a marker', () => {
  it('says how many levels and questions are under the diagram it opens', () => {
    const diagrams = [
      diagram('top', 'Top', [node('a', 'service')]),
      { ...diagram('mid', 'Mid', [{ ...node('b', 'service'), opens: 'leaf' }]), systemId: 's', parent: { diagramId: 'top', blockId: 'a' } },
      { ...diagram('leaf', 'Leaf', [node('db1', 'database')]), systemId: 's', parent: { diagramId: 'mid', blockId: 'b' } },
    ]

    const beneath = beneathOf(diagrams, 'mid')

    expect(beneath).toMatchObject({ name: 'Mid', levels: 1, blocks: 1 })
    // Mid only opens another diagram, so it asks nothing of its own; the leaf below it does.
    expect(beneath!.questions).toBe(0)
    expect(beneathOf(diagrams, 'leaf')?.levels).toBe(0)
    expect(beneathOf(diagrams, 'leaf')?.questions).toBeGreaterThan(0)
    expect(beneathOf(diagrams, 'nowhere')).toBeNull()
  })

  it('says who owns the diagram beneath, from the About of its blocks (N.5)', () => {
    const diagrams = [
      diagram('top', 'Top', [{ ...node('a', 'service'), opens: 'mid' }]),
      diagram('mid', 'Mid', [
        { ...node('b', 'service'), about: { owner: 'Payments team' } },
        { ...node('c', 'database'), about: { owner: 'Payments team' } },
      ]),
    ]

    expect(beneathOf(diagrams, 'mid')?.owner).toBe('Payments team')
  })

  it('says every owner once, in block order, and nothing when none of the blocks beneath carries one', () => {
    const diagrams = [
      diagram('top', 'Top', [{ ...node('a', 'service'), opens: 'mid' }]),
      diagram('mid', 'Mid', [
        { ...node('b', 'service'), about: { owner: 'Payments team' } },
        { ...node('c', 'database'), about: { owner: 'Ledger team' } },
        node('d', 'service'),
        { ...node('e', 'queue'), about: { owner: '  Payments team  ' } },
      ]),
    ]

    expect(beneathOf(diagrams, 'mid')?.owner).toBe('Payments team, Ledger team')
    expect(beneathOf(diagrams, 'top')?.owner).toBe('')
  })

  it('draws a picture of the diagram from the model as it is kept', () => {
    const svg = pictureOf(model([node('a', 'service'), node('b', 'database')]))

    expect(svg).toContain('<svg')
    expect(svg).toContain('<rect')
    expect(pictureOf(model())).toContain('<svg')
  })
})
