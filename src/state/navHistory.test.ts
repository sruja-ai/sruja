import { describe, expect, it, vi } from 'vitest'
import { currentMapVisit, rememberMapVisit, entryOf, remember, restoreJourney } from './navHistory.ts'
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

  it('keeps the Context tab in an entry, and drops a tab it does not know', () => {
    expect(entryOf({ id: 'd1', trail: [], pick: null, tab: 'context', panelOpen: true })).toEqual({ id: 'd1', trail: [], pick: null, tab: 'context', panelOpen: true })
    expect(entryOf({ id: 'd1', trail: [], pick: null, tab: 'no-such-tab' })).toEqual({ id: 'd1', trail: [], pick: null })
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

describe('putting a journey preview back', () => {
  const withFlow = () => ({ ...model([node('api', 'service')]), flows: [{ id: 'flow', name: 'Nightly load', steps: [{ id: 's1', type: 'process' as const, caption: 'One.' }, { id: 's2', type: 'process' as const, caption: 'Two.' }] }] })
  const ui = (recording = false) => ({ recording, setFlow: vi.fn(), setStep: vi.fn() })

  it('clears the preview an entry kept none of', () => {
    const state = ui()
    expect(restoreJourney(state, withFlow(), null, undefined)).toBe(false)
    expect(state.setFlow).toHaveBeenCalledWith(null)
    expect(state.setStep).toHaveBeenCalledWith(null)
  })

  it('highlights no step when the entry kept a journey with none picked', () => {
    const state = ui()
    expect(restoreJourney(state, withFlow(), 'flow', null)).toBe(true)
    expect(state.setFlow).toHaveBeenCalledWith('flow')
    expect(state.setStep).toHaveBeenCalledWith(null)
  })

  it('shows the first step for an older entry, or one whose step is gone', () => {
    const older = ui()
    restoreJourney(older, withFlow(), 'flow', undefined)
    expect(older.setStep).toHaveBeenCalledWith('s1')
    const gone = ui()
    restoreJourney(gone, withFlow(), 'flow', 'nope')
    expect(gone.setStep).toHaveBeenCalledWith('s1')
  })

  it('puts back the step it kept', () => {
    const state = ui()
    expect(restoreJourney(state, withFlow(), 'flow', 's2')).toBe(true)
    expect(state.setStep).toHaveBeenCalledWith('s2')
  })

  it('leaves a running recording’s flow and step alone', () => {
    const state = ui(true)
    expect(restoreJourney(state, withFlow(), null, undefined)).toBe(false)
    expect(state.setFlow).not.toHaveBeenCalled()
    expect(state.setStep).not.toHaveBeenCalled()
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

it('restores the diagram navigator only for a matching system and diagram and keeps it on replace', () => {
  const state = { id: 'orders', systemId: 'checkout', trail: [], pick: null }
  const visit = { cursor: 'ledger', scroll: 90, revision: 31 }
  const browser = { state, replaceState: vi.fn((value: typeof state) => { browser.state = value }) }
  vi.stubGlobal('history', browser)
  vi.stubGlobal('location', { pathname: '/', search: '', hash: '' })
  try {
    rememberMapVisit('inventory', 'orders', visit)
    expect(browser.replaceState).not.toHaveBeenCalled()
    rememberMapVisit('checkout', 'orders', visit)
    expect(currentMapVisit('checkout', 'orders')).toEqual(visit)
    expect(currentMapVisit('checkout', 'ledger')).toBeUndefined()
    remember(state, true)
    expect(entryOf(browser.state)?.mapVisit).toEqual(visit)
    expect(browser.replaceState).toHaveBeenCalledTimes(2)
    expect(entryOf({ ...state, mapVisit: { ...visit, scroll: -1 } })?.mapVisit).toBeUndefined()
    expect(entryOf({ ...state, mapVisit: { ...visit, model: 'outdated' } })?.mapVisit).toEqual(visit)
  } finally {
    vi.unstubAllGlobals()
  }
})

it('preserves a valid lens and ignores unknown history values', () => {
  const entry = { id: 'd', trail: [], selected: { nodes: ['api'], edges: [] }, tab: 'changes' }
  expect(entryOf({ ...entry, lens: 'changes' })).toMatchObject({ ...entry, lens: 'changes' })
  expect(entryOf({ ...entry, lens: 'settings' })).not.toHaveProperty('lens')
})
