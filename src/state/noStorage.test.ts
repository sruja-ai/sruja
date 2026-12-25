import { beforeEach, describe, expect, it } from 'vitest'
import { NOT_KEPT } from '../io/storage.ts'
import { refusePageStorage } from '../testing/pageStorage.ts'
import { model, node } from '../testing/fixtures.ts'
import { createDiagramsState, useDiagrams } from './diagrams.ts'
import { emptyHistory } from './history.ts'
import { createInitialState, useDiagram } from './store.ts'
import { keepUndo, keptUndo } from './undoKeeper.ts'
import { useUi } from './ui.ts'

/*
 * With the browser's own storages and no stand-in in their place. The other tests of these two hand a stand-in to each,
 * which the app never does, and in a browser set to block what sites keep both storages throw to be read.
 */
describe('with a browser that gives a page no storage', () => {
  beforeEach(() => {
    useDiagram.setState(createInitialState(), true)
    useUi.setState({ toasts: [] })
    useDiagrams.setState(createDiagramsState(), true)
  })

  it('the steps back are kept nowhere, which is no reason to stop', () => {
    const giveBack = refusePageStorage()
    try {
      expect(() => keepUndo('lake', { past: [model([node('svc', 'service')])], future: [] }, model([]))).not.toThrow()
      expect(keptUndo('lake', model([]))).toEqual(emptyHistory())
    } finally {
      giveBack()
    }
  })

  it('a new diagram is not made when nothing can be kept, and the message says so with the way out', async () => {
    useDiagrams.getState().adopt({ id: 'd1', name: 'Old', viewport: null, listing: [{ id: 'd1', name: 'Old', savedAt: 1 }] })
    const giveBack = refusePageStorage()
    try {
      await useDiagrams.getState().create('Orders')

      // The keeper refused, so nothing happened: the visitor stays on what was there, and the word
      // is said with the way out (download it).
      expect(useDiagrams.getState().name).toBe('Old')
      expect(useUi.getState().toasts.map((toast) => toast.message)).toEqual([NOT_KEPT])
    } finally {
      giveBack()
    }
  })
})
