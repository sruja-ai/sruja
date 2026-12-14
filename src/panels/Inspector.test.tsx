import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'

// The panel is drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('@xyflow/react', async (original) => ({ ...(await original<typeof import('@xyflow/react')>()), useReactFlow: () => ({}) }))

import type { PackManifest } from '../packs/types.ts'
import { core } from '../packs/core/manifest.ts'
import { Inspector } from './Inspector.tsx'

/**
 * With nothing selected, the inspector is where the level the diagram is drawn at is set (spec 12):
 * one of the C4 levels, or none of them.
 */

const drawing = () => model([node('svc1', 'service'), node('db1', 'database')], [edge('svc1', 'db1')])

describe('the level of the diagram, set with nothing selected', () => {
  beforeEach(() => {
    useDiagram.setState(createInitialState(), true)
    useDiagram.setState({ model: drawing() })
    useUi.setState({ panelOpen: true, tab: 'properties', selected: { nodes: [], edges: [] }, toasts: [] })
  })

  it('is offered with nothing selected, among the three levels and none of them', () => {
    const said = renderToStaticMarkup(<Inspector />)

    expect(said).toContain('Level of the diagram')
    expect(said).toContain('System context')
    expect(said).toContain('Containers')
    expect(said).toContain('Components')
    expect(said).toContain('None of them')
  })

  it('shows the level the diagram is drawn at', () => {
    useDiagram.setState({ model: { ...drawing(), level: 'containers' } })

    const said = renderToStaticMarkup(<Inspector />)

    // The level is the option chosen, and none of them is not.
    expect(said).toContain('<option value="containers" selected')
    expect(said).not.toContain('<option value="" selected')
  })

  it('says nothing of a level while a block is selected', () => {
    useUi.setState({ selected: { nodes: ['svc1'], edges: [] } })

    expect(renderToStaticMarkup(<Inspector />)).not.toContain('Level of the diagram')
  })
})

describe('the address of a block on the documentation of its provider', () => {
  it('is shown under the block as a way to check what it says', async () => {
    const documented: PackManifest = {
      id: 'cloud',
      name: 'Cloud',
      version: '1.0.0',
      description: 'A pack with one documented block.',
      palette: [{ type: 'runner', label: 'Runner', colour: '#4F6BED', category: 'Compute', extends: 'service', docs: 'https://docs.aws.amazon.com/lambda/' }],
      rules: [],
    }
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(model([node('r1', 'runner')], []))
    useDiagram.setState({ packs: [core, documented] })
    useUi.setState({ panelOpen: true, tab: 'properties', selected: { nodes: ['r1'], edges: [] }, toasts: [] })

    const said = renderToStaticMarkup(<Inspector />)

    expect(said).toContain('On the provider’s documentation')
    expect(said).toContain('https://docs.aws.amazon.com/lambda/')
  })

  it('is shown for nothing when the block names no page', async () => {
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(model([node('svc1', 'service')], []))
    useUi.setState({ panelOpen: true, tab: 'properties', selected: { nodes: ['svc1'], edges: [] }, toasts: [] })

    expect(renderToStaticMarkup(<Inspector />)).not.toContain('On the provider’s documentation')
  })
})
