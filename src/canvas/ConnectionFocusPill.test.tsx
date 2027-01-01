import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { ConnectionFocusPill } from './ConnectionFocusPill.tsx'

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllGlobals()
  useUi.setState(useUi.getInitialState(), true)
  useDiagram.setState(useDiagram.getInitialState(), true)
})

it('names the focused connection, and Show all clears the review selection without changing the diagram', () => {
  const focus = vi.fn()
  vi.stubGlobal('CSS', { escape: (id: string) => id })
  vi.stubGlobal('document', { querySelector: (selector: string) => (selector.includes('data-id="api->db"') ? { focus } : null) })
  const diagram = model([node('api', 'service'), node('db', 'database')], [edge('api', 'db', { interaction: 'reads' })])
  useDiagram.setState({ model: diagram })
  useUi.getState().select({ edges: ['api->db'] }, { fromReview: true })

  expect(renderToStaticMarkup(<ConnectionFocusPill edgeId="api->db" />)).toContain('Focusing <strong>Connection: api reads from db</strong>')
  const button = vi.mocked(jsxDEV).mock.calls.map(([, props]) => props as { children?: unknown; onClick?: () => void }).find((props) => props.onClick)
  expect(button?.children).toBe('Show all')
  button?.onClick?.()

  expect(useUi.getState()).toMatchObject({ selected: { nodes: [], edges: [] }, reviewSelection: null })
  expect(useDiagram.getState().model).toBe(diagram)
  expect(focus).toHaveBeenCalledOnce()
})
