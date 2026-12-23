import type { ReactFlowInstance } from '@xyflow/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { revealTarget } from '../canvas/focus.ts'
import type { Saved, Stop, StorageLike } from '../io/storage.ts'
import { DEFAULT_VIEWPORT, saveSaved } from '../io/storage.ts'
import { createDiagramsState, useDiagramStorage, useDiagrams } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { node, savedWith, stored, systemRecord } from '../testing/fixtures.ts'
import { followTo } from './followTo.ts'

/*
 * Following a question to a diagram another than the one on screen opens it the way any move of the person's own does,
 * and the opening, the pick and the review are answers of the real stores, which are driven here. The one part that is
 * only a page's — that the whole-system review's own cards follow within one diagram by moving the view alone — is the
 * choice inside the card's press handler, which a server that draws once has none of: it is read from the source at the
 * foot of this file, as the canvas's other chrome is. The look at the block once its landing settles stands behind the
 * frame the page asks for, which is held and flushed here by hand.
 */
vi.mock('../canvas/focus.ts', async (original) => {
  const real = await original<typeof import('../canvas/focus.ts')>()
  return { ...real, revealTarget: vi.fn() }
})

const reveal = vi.mocked(revealTarget)

/** The turn the page is asked for, held so a test can let it come when it chooses. */
const held: ((at: number) => void)[] = []

/** A canvas of the flow library, as far as the follow is concerned with it: the look is handed it whole. */
const flow = { fitView: vi.fn(async () => {}), getZoom: () => 1 } as unknown as ReactFlowInstance

/** Payments: an overview with an API inside it, kept in the browser, the overview on screen. */
const seedPayments = (): void => {
  const top = stored('pay-root', 'Payments overview', [node('svc1', 'service')], { systemId: 's1' })
  const inside = stored('pay-in', 'Payment API, inside', [node('db1', 'database')], { systemId: 's1', parent: { diagramId: 'pay-root', blockId: 'svc1' } })
  const saved: Saved = savedWith([top, inside], { systems: { s1: systemRecord('s1', 'Payments', 'pay-root') }, open: 'pay-root' })
  saveSaved(saved, storage())
  useDiagrams.setState(createDiagramsState(), true)
  useDiagrams.getState().adopt({
    id: 'pay-root',
    name: 'Payments overview',
    viewport: DEFAULT_VIEWPORT,
    listing: [top, inside].map((one, at) => ({ id: one.id, name: one.name, savedAt: at + 1 })),
  })
}

/** The page's storage as this test keeps it: a map in place of what the browser holds, one per test. */
const storage = (): StorageLike => book

/** The storage this test keeps its book in, made once per test and shared by the keeper and the seed. */
let book: StorageLike

/** The map in place of what the browser holds. */
const freshBook = (): StorageLike => {
  const entries = new Map<string, string>()
  return {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => void entries.set(key, value),
    removeItem: (key: string) => void entries.delete(key),
  }
}

beforeEach(() => {
  book = freshBook()
  useDiagram.setState(createInitialState(), true)
  useDiagramStorage(book)
  useUi.setState({ panelOpen: false, tab: 'properties', selected: { nodes: [], edges: [] } })
  vi.stubGlobal('requestAnimationFrame', (run: (at: number) => void) => (held.push(run), held.length))
})

afterEach(() => {
  vi.unstubAllGlobals()
  held.length = 0
})

describe('following a question to the diagram it is asked in', () => {
  it('opens the other diagram the way a move of the person\u2019s own does — one entry pushed — shows the review, and picks the block it asks about', async () => {
    seedPayments()

    await followTo('pay-in', 'db1', flow)

    expect(useDiagrams.getState().id).toBe('pay-in')
    const trail: Stop[] = useDiagrams.getState().trail
    expect(trail.map((stop) => stop.diagram)).toEqual(['pay-root'])
    expect(useUi.getState().panelOpen).toBe(true)
    expect(useUi.getState().tab).toBe('review')
    expect(useUi.getState().selected.nodes).toEqual(['db1'])

    // Once its landing settles, the block the question is about is looked at, on the canvas the page has.
    for (const run of held.splice(0)) run(0)
    expect(reveal).toHaveBeenCalledOnce()
    expect(reveal.mock.calls[0]?.[0]).toBe('db1')
    expect(reveal.mock.calls[0]?.[1]).toBe(flow)
    expect(reveal.mock.calls[0]?.[2]?.nodes.map((one) => one.id)).toContain('db1')
    expect(reveal.mock.calls[0]?.[3]).toEqual({ fromReview: true })
  })

  it('picks nothing and shows nothing where the ask is refused, the diagram being gone', async () => {
    seedPayments()

    await followTo('nowhere', 'db1', flow)

    expect(useDiagrams.getState().id).toBe('pay-root')
    expect(useUi.getState().tab).not.toBe('review')
    expect(held).toEqual([])
    expect(reveal).not.toHaveBeenCalled()
  })

  it('picks nothing when the ask was superseded while its landing settled', async () => {
    seedPayments()

    await followTo('pay-in', 'db1', flow)
    expect(useUi.getState().tab).toBe('review')
    expect(useDiagrams.getState().id).toBe('pay-in')

    // The person has moved on before the frame came: the landing is overtaken, and looks at nothing.
    await useDiagrams.getState().open('pay-root')
    expect(useDiagrams.getState().id).toBe('pay-root')

    for (const run of held.splice(0)) run(0)
    expect(reveal).not.toHaveBeenCalled()
  })
})

// The card's press is a page's to make: which way it follows — the view alone within this diagram,
// the opening of another — is the choice in its handler, read from the source, as the canvas's
// other chrome is. The shape is read, not the words beside it: a comment there may say what it
// likes, so long as the same diagram looks and another opens.
describe('the follow within the diagram the question is asked in', () => {
  it('moves the view alone, with no opening and nothing written to the history', () => {
    const [system] = Object.values(import.meta.glob<string>('./WholeSystem.tsx', { eager: true, query: '?raw', import: 'default' }))

    expect(system).toMatch(
      /const follow = \(finding: Finding\) => \{[\s\S]{0,200}?if \(useDiagrams\.getState\(\)\.id === group\.diagramId\) \{[\s\S]{0,80}?revealTarget\(finding\.targetId, flow, useDiagram\.getState\(\)\.model, \{ fromReview: true \}\)[\s\S]{0,40}?return[\s\S]{0,80}?void followTo\(group\.diagramId, finding\.targetId, flow\)/,
    )
  })
})
