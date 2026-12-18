import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_VIEWPORT, saveSaved } from '../io/storage.ts'
import type { StorageLike } from '../io/storage.ts'
import { model, node } from '../testing/fixtures.ts'
import { createDiagramsState, diagramsKept, useDiagramStorage, useDiagrams } from './diagrams.ts'
import { createInitialState, useDiagram } from './store.ts'
import { useUi } from './ui.ts'
import { openExampleLink } from './examples.ts'
import { drawingText } from '../io/drawings.ts'
import { importDiagram } from '../io/importExport.ts'

// The example a link names is read from the files shipped beside the app: here, one bundle of our
// own, so the walk through the link is held against a bundle whose root names a journey.
vi.mock('../io/drawings.ts', async (original) => {
  const actual = await original<typeof import('../io/drawings.ts')>()
  const bundle = JSON.stringify({
    diagrams: [
      {
        id: 'pay-top',
        name: 'Payments platform',
        model: {
          ...model([node('platform', 'softwareSystem')]),
          flows: [{ id: 'f1', name: 'A tap', steps: [] }],
          overview: { purpose: 'Moves money.', journeys: [{ diagram: 'pay-top', flow: 'f1' }] },
        },
      },
      { id: 'inner', name: 'Payment service, inside', model: model([node('chargeApi', 'service')]) },
    ],
  })
  return { ...actual, drawingText: (id: string) => (id === 'payments-platform' ? bundle : null) }
})

function standIn(): StorageLike {
  const entries = new Map<string, string>()
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    removeItem: (key) => void entries.delete(key),
  }
}

describe('opening an example by a link', () => {
  beforeEach(() => {
    const storage = standIn()
    useDiagramStorage(storage)
    useDiagram.setState(createInitialState(), true)
    useDiagrams.setState(createDiagramsState(), true)
    useUi.setState({ toasts: [] })
    // A kept drawing already carries the id the example's root has in its file, so the open has to
    // rename around it — the very case where a discarded root id loses the chosen journeys.
    saveSaved(
      {
        version: 3,
        systems: {},
        open: 'pay-top',
        prefs: {},
        diagrams: [{ id: 'pay-top', name: 'An older drawing', model: model([node('old', 'service')]), viewport: DEFAULT_VIEWPORT, savedAt: 1, systemId: '', parent: null }],
      },
      storage,
    )
  })

  it("keeps the overview's chosen journeys pointing at the ids the diagrams are kept under", async () => {
    const probe = await importDiagram((await drawingText('payments-platform'))!)
    console.log('IMPORT:', probe.ok ? 'ok' : JSON.stringify(probe.errors))
    const opened = await openExampleLink({ id: 'payments-platform', present: false })
    expect(opened).not.toBe('not known')

    const diagrams = diagramsKept()
    const root = diagrams.find((one) => one.model.overview !== undefined)
    expect(root).toBeDefined()
    // The journey names the root itself, so it must carry the root's new id: the choice resolves
    // against the kept diagrams as they are now, not against the file's old ids.
    expect(root!.model.overview!.journeys).toEqual([{ diagram: root!.id, flow: 'f1' }])
  })
})
