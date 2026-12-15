import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'

// The panel is drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

import { FlowsPanel } from './FlowsPanel.tsx'

/** Under a scenario, the way to see it as a sequence (spec 12): a sheet of lifelines, read from the steps. */
describe('showing a scenario as a sequence', () => {
  beforeEach(() => {
    useDiagram.setState(createInitialState(), true)
    useUi.setState({ flowId: null, stepId: null, recording: false, toasts: [] })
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

  it('shows a Back up button in the Flows tab when recording inside a child diagram', () => {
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
  })
})
