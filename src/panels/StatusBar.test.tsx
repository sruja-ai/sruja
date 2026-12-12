import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'

// The status line asks the canvas only how far it is zoomed. Nothing here has a canvas to zoom.
vi.mock('@xyflow/react', async (original) => ({ ...(await original<typeof import('@xyflow/react')>()), useViewport: () => ({ x: 0, y: 0, zoom: 1 }) }))

// The line is drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

import { StatusBar } from './StatusBar.tsx'

/** What the line says, without its markup. */
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

describe('the status line', () => {
  beforeEach(async () => {
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(model([node('svc1', 'service'), node('db1', 'database')], [edge('svc1', 'db1')]))
    useUi.setState({ tool: 'select', selected: { nodes: [], edges: [] }, linkFrom: null, saved: 'idle', toasts: [] })
  })

  it('teaches the keys of the tools while nothing else is being done, since the canvas no longer carries their buttons', () => {
    const said = words(renderToStaticMarkup(<StatusBar />))

    expect(said).toContain('Shift+L to connect')
    expect(said).toContain('Shift+drag')
    expect(said).toContain('Space')
  })

  it('keeps what it says while the connect tool is chosen', () => {
    useUi.getState().setTool('connect')

    expect(words(renderToStaticMarkup(<StatusBar />))).toContain('Connect: click the block the link starts from.')
  })

  it('keeps what it says while the box tool is chosen', () => {
    useUi.getState().setTool('box')

    expect(words(renderToStaticMarkup(<StatusBar />))).toContain('Box select: drag on empty canvas. Hold Space to pan.')
  })
})
