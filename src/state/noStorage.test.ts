import { beforeEach, describe, expect, it } from 'vitest'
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
      expect(() => keepUndo('lake', { past: [model([node('svc', 'service')])], future: [] })).not.toThrow()
      expect(keptUndo('lake')).toEqual(emptyHistory())
    } finally {
      giveBack()
    }
  })

  it('a new diagram still opens, and the message says that the diagrams could not be kept', async () => {
    useDiagrams.getState().adopt({ id: 'd1', name: 'Old', viewport: null, listing: [{ id: 'd1', name: 'Old', savedAt: 1 }] })
    const giveBack = refusePageStorage()
    try {
      await useDiagrams.getState().create('Orders')

      expect(useDiagrams.getState().name).toBe('Orders')
      expect(useUi.getState().toasts.map((toast) => toast.message)).toEqual([
        'This browser could not keep the diagrams. It may be full, or in a private mode that keeps nothing.',
      ])
    } finally {
      giveBack()
    }
  })
})
