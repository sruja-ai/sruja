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
const savedWith = (about?: { owner: string }): Saved => ({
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
  ],
})

describe('the peek card', () => {
  it('says who owns the diagram beneath, from the About of its blocks (N.5)', () => {
    saveSaved(savedWith({ owner: 'Payments team' }), storage)

    const html = renderToStaticMarkup(<PeekCard opensId="beneath" onClose={() => {}} />)

    expect(html).toContain('peek-card__owner')
    expect(html).toContain('Payments team')
  })

  it('says nothing of the owner when none of the blocks beneath carries one', () => {
    saveSaved(savedWith(), storage)

    const html = renderToStaticMarkup(<PeekCard opensId="beneath" onClose={() => {}} />)

    expect(html).not.toContain('peek-card__owner')
    // The rest of the card is still there.
    expect(html).toContain('peek-card__name')
    expect(html).toContain('peek-card__facts')
  })
})

describe('the peek card with inherited owners (roadmap #166)', () => {
  it('says who owns the diagram beneath when the owner comes from the diagram defaults', () => {
    const saved = savedWith()
    saved.diagrams[1]!.model = { ...saved.diagrams[1]!.model, about: { owner: 'Platform team' } }
    saveSaved(saved, storage)

    const html = renderToStaticMarkup(<PeekCard opensId="beneath" onClose={() => {}} />)

    expect(html).toContain('peek-card__owner')
    expect(html).toContain('Platform team')
  })
})
