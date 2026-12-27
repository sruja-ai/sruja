import { beforeEach, describe, expect, it } from 'vitest'
import { UNTITLED_DIAGRAM } from '../io/storage.ts'
import type { StorageLike } from '../io/storage.ts'
import { core } from '../packs/core/manifest.ts'
import { model, node } from '../testing/fixtures.ts'
import { examplesFor, openExample } from '../state/examples.ts'
import { createDiagramsState, useDiagramStorage, useDiagrams } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { useUndoStorage } from '../state/undoKeeper.ts'
import { CHALLENGES } from './levels.ts'
import { challengeSample } from './open.ts'

function standIn(): StorageLike {
  const entries = new Map<string, string>()
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    removeItem: (key) => void entries.delete(key),
  }
}

beforeEach(() => {
  useDiagram.setState(createInitialState(), true)
  useDiagrams.setState(createDiagramsState(), true)
  useDiagramStorage(standIn())
  useUndoStorage(standIn())
  useUi.setState({ toasts: [] })
})

describe('opening a challenge', () => {
  it('takes the place of an empty, unnamed diagram, and opens on the Challenge tab', async () => {
    useDiagrams.getState().adopt({ id: 'd1', name: UNTITLED_DIAGRAM, viewport: null, listing: [] })

    expect(await openExample(challengeSample(CHALLENGES[0]!))).toBe('in place')
    expect(useDiagram.getState().model.challenge).toBe('one-of-everything')
    expect(useDiagrams.getState().name).toBe('One of everything')
    expect(useUi.getState().tab).toBe('challenge')
  })

  it('opens beside a diagram that has something in it, and leaves that one as it was', async () => {
    useDiagrams.getState().adopt({ id: 'd1', name: 'Work in progress', viewport: null, listing: [] })
    await useDiagram.getState().open(model([node('svc1', 'service')]))
    const before = useDiagram.getState().model

    expect(await openExample(challengeSample(CHALLENGES[0]!))).toBe('new')
    expect(useUi.getState().tab).toBe('challenge')
    await useDiagrams.getState().open('d1')
    expect(useDiagram.getState().model).toEqual(before)
  })

  it('leaves review closed for a regular example', async () => {
    useDiagrams.getState().adopt({ id: 'd1', name: UNTITLED_DIAGRAM, viewport: null, listing: [] })

    await openExample(examplesFor([core])[0]!)

    expect(useUi.getState()).toMatchObject({ tab: 'properties', reviewMarks: false })
  })
})
