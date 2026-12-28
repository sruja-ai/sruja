import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { BlockFocusPill } from './BlockFocusPill.tsx'
import { directConnections } from './directConnections.ts'

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllGlobals()
  useUi.setState(useUi.getInitialState(), true)
  useDiagram.setState(useDiagram.getInitialState(), true)
})

it('names the focused block, and Show all clears the selection and leaves the keyboard on the block', () => {
  const focus = vi.fn()
  vi.stubGlobal('CSS', { escape: (id: string) => id })
  vi.stubGlobal('document', { querySelector: (selector: string) => (selector.includes('data-id="api"') ? { focus } : null) })
  useDiagram.setState({ model: model([{ ...node('api', 'service'), name: 'Orders API' }]) })
  useUi.getState().select({ nodes: ['api'] })

  expect(renderToStaticMarkup(<BlockFocusPill blockId="api" />)).toContain('Focusing <strong>Orders API</strong>')
  const button = vi.mocked(jsxDEV).mock.calls.map(([, props]) => props as { children?: unknown; onClick?: () => void }).find((props) => props.onClick)
  expect(button?.children).toBe('Show all')
  button?.onClick?.()

  expect(useUi.getState().selected).toEqual({ nodes: [], edges: [] })
  expect(focus).toHaveBeenCalledOnce()
})

it('shows named direct neighbors, groups parallel edges, and counts self-loops once', () => {
  const nodes = [node('api', 'service'), node('db', 'database'), node('queue', 'queue')]
  nodes[0]!.name = 'Orders API'
  nodes[1]!.name = 'Long named persistence store'
  const connections = directConnections('api', nodes, [
    edge('db', 'api', {}, 'db-in-1'), edge('db', 'api', {}, 'db-in-2'),
    edge('api', 'queue', {}, 'queue-out'), edge('api', 'api', {}, 'loop-1'), edge('api', 'api', {}, 'loop-2'),
  ])
  useDiagram.setState({ model: model(nodes, [
    edge('db', 'api', {}, 'db-in-1'), edge('db', 'api', {}, 'db-in-2'),
    edge('api', 'queue', {}, 'queue-out'), edge('api', 'api', {}, 'loop-1'), edge('api', 'api', {}, 'loop-2'),
  ]) })

  expect(connections).toEqual({
    incoming: [{ id: 'db', name: 'Long named persistence store', count: 2 }],
    outgoing: [{ id: 'queue', name: 'queue', count: 1 }], selfLoops: 2,
  })
  const markup = renderToStaticMarkup(<BlockFocusPill blockId="api" />)
  expect(markup).toContain('Connections, 5 total edges, 2 incoming, 1 outgoing, 2 self-loops')
  expect(markup).toContain('Connections <span aria-hidden="true">5</span>')
  expect(markup).toContain('Long named persistence store')
  expect(markup).toContain('2 connections')
  expect(markup).toContain('Self-loops')
  expect((markup.match(/Self-loops/g) ?? []).length).toBe(1)
})
