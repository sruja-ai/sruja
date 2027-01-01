import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { jsxDEV } from 'react/jsx-dev-runtime'
// The mock of react is built on the panel's slots, so this import stands before the bar's own.
import { panelReactHooks, panelTest } from '../testing/panelTest.ts'
import { usePresentFocus } from '../canvas/presentFocus.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { PresentBar } from './PresentBar.tsx'

// The bar is drawn the way a server draws it, with the state and effects of the panel kept between draws.
vi.mock('react/jsx-dev-runtime', { spy: true })
// The stores are read as they stand now, as a client render reads them (testing/drawnOnce.ts): zustand's own server
// read would hand the bar the state the page started with, and no talk at all.
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

const panel = panelTest(() => renderToStaticMarkup(<PresentBar />))
vi.mock('react', async (original) => {
  const react = await original<typeof import('react')>()
  const hooks = panelReactHooks(() => panel.slots())
  return { ...react, ...hooks, useLayoutEffect: hooks.useEffect }
})
// The bar asks React Flow for nothing while it floats over the canvas; the camera hook owns the view now.
vi.mock('@xyflow/react', async (original) => ({ ...(await original<typeof import('@xyflow/react')>()), useReactFlow: () => ({ fitView: vi.fn() }) }))

/** A diagram with an order scenario of two steps, the first lighting the API alone. */
const drawing = {
  ...model([node('api', 'service'), node('db', 'database')], [edge('api', 'db')]),
  flows: [
    {
      id: 'f1',
      name: 'Save an order',
      steps: [
        { id: 's1', type: 'process' as const, caption: 'The customer places an order.', nodes: ['api'] },
        { id: 's2', type: 'message' as const, caption: 'The API saves the order in the database.', edge: 'api->db' },
      ],
    },
  ],
}

beforeEach(() => {
  panel.reset()
  useDiagram.setState({ model: drawing })
  useUi.setState({ presenting: { flowId: 'f1', index: 0, away: null }, followCamera: true })
  // A browser that answers nothing about the screen, so the bar runs in the window.
  vi.stubGlobal('window', { matchMedia: () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }) })
  vi.stubGlobal('document', Object.assign(new EventTarget(), { activeElement: null, documentElement: {}, fullscreenElement: null }))
})

afterEach(() => {
  panel.dispose()
  vi.unstubAllGlobals()
  usePresentFocus.getState().showFull(false)
  useUi.setState(useUi.getInitialState(), true)
  useDiagram.setState(useDiagram.getInitialState(), true)
})

describe('the compact playback of a talk', () => {
  it('keeps direct step navigation alongside the narration', () => {
    const html = panel.draw()

    expect(html).toContain('aria-label="Presenting"')
    expect(html).toContain('id="present-caption"')
    expect(html).toContain('aria-live="polite"')
    expect(html).toContain('The customer places an order.')
    expect(html).toContain('id="present-scenario"')
    expect(html).toContain('>Save an order</option>')
    expect(html).toContain('1 / 2')
    expect(html).toContain('aria-label="Step 2"')
  })

  it('offers the way back and the way out, named for a screen reader', () => {
    panel.draw()
    expect(panel.button('Back').disabled).toBe(true)
    expect(panel.button('Next')).toBeTruthy()
    expect(panel.button('Play')).toBeTruthy()
    expect(panel.button('Stop presenting')).toBeTruthy()
  })

  it('moves along the steps, and stays put before the first', () => {
    panel.draw()
    panel.click('Next')
    expect(useUi.getState().presenting?.index).toBe(1)
    expect(panel.button('Back').disabled).not.toBe(true)
  })

  it('plays and pauses the talk', () => {
    panel.draw()
    panel.click('Play')
    expect(useUi.getState().presenting?.playing).toBe(true)
    expect(panel.button('Pause')).toBeTruthy()
  })

  it('leaves the talk, and takes the keyboard back with it', () => {
    panel.draw()
    panel.click('Stop presenting')
    expect(useUi.getState().presenting).toBeNull()
  })

  it('changes the scenario from the bar', () => {
    useDiagram.setState({
      model: {
        ...drawing,
        flows: [...drawing.flows, { id: 'f2', name: 'Pay for an order', steps: [{ id: 't1', type: 'process' as const, caption: 'The card is charged.', nodes: ['api'] }] }],
      },
    })
    panel.draw()
    const select = vi.mocked(jsxDEV).mock.calls.map(([, own]) => own as { id?: string; onChange?: (event: { target: { value: string } }) => void }).find(({ id }) => id === 'present-scenario')
    select?.onChange?.({ target: { value: 'f2' } })
    panel.draw()
    expect(useUi.getState().presenting).toMatchObject({ flowId: 'f2', index: 0 })
  })

  it('toggles the whole architecture, and says which view is on', () => {
    panel.draw()
    const pressedOf = () => (panel.button('Show the whole architecture') as unknown as { 'aria-pressed'?: boolean })['aria-pressed']
    expect(pressedOf()).toBe(false)

    panel.click('Show the whole architecture')
    expect(usePresentFocus.getState().full).toBe(true)
    expect(pressedOf()).toBe(true)

    panel.click('Show the whole architecture')
    expect(usePresentFocus.getState().full).toBe(false)
    expect(pressedOf()).toBe(false)
  })

  it('toggles whether the camera follows the steps', () => {
    panel.draw()
    panel.click('The view follows each step. Click to keep it still.')
    expect(useUi.getState().followCamera).toBe(false)
  })

  it('reads the whole of the talk as a transcript, with the step on show marked', () => {
    const html = panel.draw()
    expect(html).toContain('aria-label="Transcript"')
    expect(html).toContain('aria-current="step"')
    expect(html).toContain('The API saves the order in the database.')
  })
})
