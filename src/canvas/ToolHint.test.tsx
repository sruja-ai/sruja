import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'

// The line is drawn once, the way a server draws a page, so each store is read as it is now and not as it was made (testing/drawnOnce.ts).
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

import { ToolHint } from './ToolHint.tsx'

/**
 * The hint of the tool in use floats over the canvas instead of standing in the line under it, so that no word of it can
 * stretch that line and move every block on the canvas in the middle of the action.
 */
describe('the floating tool hint', () => {
  beforeEach(async () => {
    useDiagram.setState(createInitialState(), true)
    const named = { ...node('svc1', 'service'), name: 'Service 1' }
    await useDiagram.getState().open(model([named, node('db1', 'database')], [edge('svc1', 'db1')]))
    useUi.setState({ tool: 'select', selected: { nodes: [], edges: [] }, linkFrom: null, saved: 'idle', toasts: [] })
  })

  it('says nothing while the select tool is chosen, since the line under the canvas already teaches the keys', () => {
    expect(renderToStaticMarkup(<ToolHint />)).toBe('')
  })

  it('tells the next click of the connect tool, as a status the quiet way', () => {
    useUi.getState().setTool('connect')

    const html = renderToStaticMarkup(<ToolHint />)

    expect(html).toContain('role="status"')
    expect(html).toContain('Connect: click the block the link starts from, or choose it with the arrow keys and press Enter. Esc to finish.')
  })

  it('names the block the link starts from, so the next click is clear', async () => {
    useUi.setState({ tool: 'connect', linkFrom: 'svc1' })

    const said = renderToStaticMarkup(<ToolHint />).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

    expect(said).toContain('Link from Service 1: click another block to join it, or choose one with the arrow keys and press Enter. Esc gives up.')
  })

  it('tells the next drag of the box tool', () => {
    useUi.getState().setTool('box')

    expect(renderToStaticMarkup(<ToolHint />)).toContain('Box select: drag on empty canvas. Hold Space to pan.')
  })
})
