import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it } from 'vitest'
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
