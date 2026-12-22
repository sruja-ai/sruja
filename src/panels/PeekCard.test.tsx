import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// The card is drawn once, the way a server draws a page, so each store is read as it is now (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
import { PeekCard } from './PeekCard.tsx'
import { createDiagramsState, useDiagramStorage, useDiagrams } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { saveSaved, DEFAULT_VIEWPORT } from '../io/storage.ts'
import type { Saved, StorageLike } from '../io/storage.ts'
import { model, node } from '../testing/fixtures.ts'

// The card is drawn once, the way a server draws a page, so what it says is read off the markup; its
// wiring (Esc, the picture that goes in) lives in effects, which a page drawn once has none of.
function fakeStorage(): StorageLike {
  const entries = new Map<string, string>()
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    removeItem: (key) => void entries.delete(key),
  }
}

let storage: StorageLike

beforeEach(() => {
  useDiagram.setState(createInitialState(), true)
  storage = fakeStorage()
  useDiagramStorage(storage)
  useDiagrams.setState(createDiagramsState(), true)
  useUi.setState({ peekBlock: null })
})

/** A system of two diagrams; the one beneath carries an owner only when one is given. */
const savedWith = (about?: { owner: string }, extra: readonly { id: string; name: string }[] = []): Saved => ({
  version: 3,
  systems: {},
  open: 'top',
  prefs: {},
  diagrams: [
    { id: 'top', name: 'Top', model: model([{ ...node('a', 'service'), opens: 'beneath' }]), viewport: DEFAULT_VIEWPORT, savedAt: 1, systemId: '', parent: null },
    {
      id: 'beneath',
      name: 'Beneath',
      model: model(about ? [{ ...node('b', 'service'), about }] : [node('b', 'service')]),
      viewport: DEFAULT_VIEWPORT,
      savedAt: 2,
      systemId: '',
      parent: null,
    },
    ...extra.map((one) => ({ ...one, model: model([node('x', 'service')]), viewport: DEFAULT_VIEWPORT, savedAt: 3, systemId: '', parent: null })),
  ],
})

/** The card as it is drawn for the inside "beneath", with the views the block carries beside it. */
const cardFor = (views: readonly { label: string; diagram: string }[] = []): string =>
  renderToStaticMarkup(<PeekCard blockId="a" blockName="A" insideId="beneath" views={views} onClose={() => {}} />)

describe('the peek card', () => {
  it('says who owns the diagram beneath, from the About of its blocks (N.5)', () => {
    saveSaved(savedWith({ owner: 'Payments team' }), storage)

    const html = cardFor()

    expect(html).toContain('peek-card__owner')
    expect(html).toContain('Payments team')
  })

  it('says nothing of the owner when none of the blocks beneath carries one', () => {
    saveSaved(savedWith(), storage)

    const html = cardFor()

    expect(html).not.toContain('peek-card__owner')
    // The rest of the card is still there.
    expect(html).toContain('peek-card__name')
    expect(html).toContain('peek-card__facts')
  })

  it('says the named views of the block after the inside, with the label first and the diagram beside it', () => {
    saveSaved(savedWith(undefined, [{ id: 'deployed', name: 'A, deployed' }]), storage)

    const html = cardFor([{ label: 'Deployment', diagram: 'deployed' }])
    expect(html).toContain('peek-card__views')
    expect(html).toContain('Deployment')
    expect(html.indexOf('peek-card__name')).toBeLessThan(html.indexOf('Deployment'))
  })

  it('offers a view only when its diagram is kept, and offers none where the block names none', () => {
    saveSaved(savedWith(undefined, [{ id: 'deployed', name: 'A, deployed' }]), storage)

    const withGhost = cardFor([{ label: 'Ghost view', diagram: 'nowhere' }])
    expect(withGhost).not.toContain('Ghost view')
    expect(withGhost).not.toContain('peek-card__views')

    const html = cardFor()
    expect(html).not.toContain('peek-card__views')
  })

  it('says the name of the diagram a view opens beside the label', () => {
    saveSaved(savedWith(undefined, [{ id: 'deployed', name: 'A, deployed' }]), storage)

    const html = cardFor([{ label: 'Deployment', diagram: 'deployed' }])

    expect(html).toContain('peek-card__view-name')
    expect(html).toContain('A, deployed')
  })

  it('does not offer a view during a talk or a recording, which go into the inside', () => {
    const [source] = Object.values(import.meta.glob<string>('./PeekCard.tsx', { eager: true, query: '?raw', import: 'default' }))

    // The modes cannot be pressed in a page drawn once, so the wiring is read from the source:
    // the flag reads both modes, and the view button is off while it is set.
    expect(source).toMatch(/const restricted = useUi\(\(state\) => Boolean\(state\.presenting\) \|\| Boolean\(state\.recording\)\)/)
    expect(source).toMatch(/className="peek-card__go" disabled=\{restricted\}/)
  })
})

describe('the card of a block whose only ways in are named views', () => {
  it('offers the views with no picture of an inside there is not, and names the block for the screen reader', () => {
    saveSaved(savedWith(undefined, [{ id: 'deployed', name: 'A, deployed' }]), storage)

    const html = renderToStaticMarkup(
      <PeekCard blockId="a" blockName="A" insideId={undefined} views={[{ label: 'Deployment', diagram: 'deployed' }]} onClose={() => {}} />,
    )

    expect(html).toContain('peek-card__views')
    expect(html).toContain('Deployment')
    expect(html).not.toContain('peek-card__picture')
    expect(html).toContain('The named views of &quot;A&quot;')
  })
})

describe('the peek card with inherited owners (roadmap #166)', () => {
  it('says who owns the diagram beneath when the owner comes from the diagram defaults', () => {
    const saved = savedWith()
    saved.diagrams[1]!.model = { ...saved.diagrams[1]!.model, about: { owner: 'Platform team' } }
    saveSaved(saved, storage)

    const html = cardFor()

    expect(html).toContain('peek-card__owner')
    expect(html).toContain('Platform team')
  })
})

// The card of a stand-in: the block stands for one drawn in full in a diagram above, so the card says how far up, and
// nothing of what lies beneath that diagram.
describe('the card of a stand-in', () => {
  /** A system whose open diagram holds a block standing for one in the diagram `levels` above it on the way in, or in a diagram the way in does not hold. */
  function standingIn(levels: 0 | 1 | 2) {
    const standIn = { ...node('a', 'service'), opens: 'above', standIn: { diagram: 'above', block: 'orig' } }
    const above = { ...node('orig', 'service'), name: 'The original' }
    saveSaved(
      {
        version: 3,
        systems: {},
        open: 'deep',
        prefs: {},
        diagrams: [
          { id: 'above', name: 'Above', model: model([above]), viewport: DEFAULT_VIEWPORT, savedAt: 2, systemId: '', parent: null },
        ],
      },
      storage,
    )
    useDiagram.setState({ ...createInitialState(), model: model([standIn]) })
    // The way in stands outermost first: the diagram the block is drawn in full, then any diagram between it and this one.
    // With none above it on the way in, the way in holds some other diagram only.
    useDiagrams.setState({
      ...createDiagramsState(),
      id: 'deep',
      trail: [
        ...(levels === 0 ? [{ diagram: 'elsewhere', name: 'Elsewhere', block: 'other' }] : [{ diagram: 'above', name: 'Above', block: 'orig' }]),
        ...(levels === 2 ? [{ diagram: 'middle', name: 'Middle', block: 'm' }] : []),
      ],
      listing: [{ id: 'above', name: 'Above', savedAt: 2 }],
    })
    return renderToStaticMarkup(<PeekCard blockId="a" blockName="A" insideId="above" views={[]} onClose={() => {}} />)
  }

  it('says how many levels above the original is drawn, and nothing of what lies beneath', () => {
    const html = standingIn(1)

    expect(html).toContain('aria-label="Where &quot;A&quot; is drawn in full, &quot;Above&quot;"')
    expect(html).toContain('1 level above')
    expect(html).not.toContain('beneath')
    expect(html).not.toMatch(/\d+ open question/)
    expect(html).toContain('aria-label="Open &quot;Above&quot;"')
  })

  it('counts two levels above from an inside of an inside', () => {
    expect(standingIn(2)).toContain('2 levels above')
  })

  it('says how many blocks there are and no direction when the original is not on the way in', () => {
    const html = standingIn(0)

    expect(html).toContain('aria-label="Where &quot;A&quot; is drawn in full, &quot;Above&quot;"')
    expect(html).toContain('peek-card__meta">1 block</p>')
    expect(html).not.toMatch(/levels? (above|beneath)/)
  })

  it('leaves the card of an opener as it was, with what lies beneath', () => {
    saveSaved(savedWith(), storage)
    useDiagrams.setState({ ...createDiagramsState(), id: 'top', trail: [], listing: [{ id: 'top', name: 'Top', savedAt: 1 }, { id: 'beneath', name: 'Beneath', savedAt: 2 }] })
    useDiagram.setState({ ...createInitialState(), model: model([{ ...node('a', 'service'), opens: 'beneath' }]) })

    const html = renderToStaticMarkup(<PeekCard blockId="a" blockName="A" insideId="beneath" views={[]} onClose={() => {}} />)

    expect(html).toContain('aria-label="What is in &quot;Beneath&quot;"')
    expect(html).not.toContain('level above')
  })
})
