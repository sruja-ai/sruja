import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { model, node } from '../testing/fixtures.ts'
import { BlockFocusPill } from './BlockFocusPill.tsx'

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
