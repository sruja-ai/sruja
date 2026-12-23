import { ReactFlowProvider } from '@xyflow/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_VIEWPORT, saveSaved } from '../io/storage.ts'
import type { StorageLike, StoredDiagram } from '../io/storage.ts'
import { useDiagramStorage } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'

// The panel is drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

import { FlowsPanel } from './FlowsPanel.tsx'

/** The browser's storage the diagrams are kept in, read fresh for each test. */
let storage: StorageLike

/** The home diagram kept in that storage, so recording away from it reads as away (recordingHomeModel). */
function keepHome(): void {
  const home: StoredDiagram = {
    id: 'top',
    name: 'Orders',
    model: {
      ...model([node('svc1', 'service'), node('db1', 'database')], [edge('svc1', 'db1', {}, 'svc-db')]),
      flows: [
        { id: 'flow1', name: 'A request', steps: [{ id: 's1', type: 'message', caption: 'Ask.', edge: 'svc-db' }] },
        { id: 'flow2', name: 'What if the store is down', base: 'flow1', steps: [] },
      ],
    },
    viewport: DEFAULT_VIEWPORT,
    savedAt: 1,
    systemId: '',
    parent: null,
  }
  saveSaved({ version: 3, open: 'child', prefs: {}, diagrams: [home], systems: {} }, storage)
}

/** Under a scenario, the way to see it as a sequence (spec 12): a sheet of lifelines, read from the steps. */
describe('showing a scenario as a sequence', () => {
  beforeEach(() => {
    useDiagram.setState(createInitialState(), true)
    useUi.setState({ flowId: null, stepId: null, recording: false, toasts: [] })
    const entries = new Map<string, string>()
    storage = {
      getItem: (key) => entries.get(key) ?? null,
      setItem: (key, value) => void entries.set(key, value),
      removeItem: (key) => void entries.delete(key),
    }
    useDiagramStorage(storage)
  })

  it('offers it under a scenario that has steps', () => {
    useDiagram.setState({
      model: {
        ...model([node('svc1', 'service'), node('db1', 'database')], [edge('svc1', 'db1', {}, 'svc-db')]),
        flows: [{ id: 'flow1', name: 'A request', steps: [{ id: 's1', type: 'message', caption: 'Ask.', edge: 'svc-db' }] }],
      },
    })
    useUi.setState({ flowId: 'flow1' })

    const said = renderToStaticMarkup(<FlowsPanel />)

    expect(said).toContain('Show as a sequence')
    expect(said).not.toContain('aria-disabled="true"')
  })

  it('offers nothing to show while the scenario has no steps', () => {
    useDiagram.setState({
      model: {
        ...model([node('svc1', 'service')]),
        flows: [{ id: 'flow1', name: 'A request', steps: [] }],
      },
    })
    useUi.setState({ flowId: 'flow1' })

    const said = renderToStaticMarkup(<FlowsPanel />)
    // The button says its own label and is put aside while there is nothing to draw.
    const button = said.slice(said.indexOf('aria-label="Show as a sequence"'), said.indexOf('</button>', said.indexOf('aria-label="Show as a sequence"')))

    expect(said).toContain('Show as a sequence')
    expect(button).toContain('disabled')
  })

  it('shows the links of the scenario open, and a way to add one', () => {
    useDiagram.setState({
      model: { ...model([node('svc1', 'service')]), flows: [{ id: 'flow1', name: 'A request', steps: [], externalLinks: [{ url: 'https://tracker.internal/42', label: 'PAY-42' }] }] },
    })
    useUi.setState({ flowId: 'flow1' })

    const said = renderToStaticMarkup(
      <ReactFlowProvider>
        <FlowsPanel />
      </ReactFlowProvider>,
    )

    expect(said).toContain('href="https://tracker.internal/42"')
    expect(said).toContain('tracker.internal')
    expect(said).toContain('Add a link')
  })

  it('shows a Back up button in the Flows tab when recording inside a child diagram', () => {
    keepHome()
    useDiagram.setState({
      model: model([node('comp1', 'service')]),
    })
    useUi.setState({
      recording: true,
      recordingContext: {
        homeId: 'top',
        homeName: 'Orders',
        flowId: 'flow1',
        stack: [{ diagramId: 'child', diagramName: 'Orders API, inside', blockId: 'svc1' }],
      },
    })

    const said = renderToStaticMarkup(<FlowsPanel />)
    expect(said).toContain('Back up')
    // The scenario belongs to the diagram the recording started in, so its links are not offered here.
    expect(said).not.toContain('Add a link')
  })

  it('offers drafts for a variant while recording inside a child diagram', () => {
    keepHome()
    useUi.setState({
      flowId: 'flow2',
      recording: true,
      recordingContext: {
        homeId: 'top',
        homeName: 'Orders',
        flowId: 'flow2',
        stack: [{ diagramId: 'child', diagramName: 'Orders API, inside', blockId: 'svc1' }],
      },
    })

    const said = renderToStaticMarkup(<FlowsPanel />)

    expect(said).toContain('Record what happens instead')
  })
})
