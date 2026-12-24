import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { model, node } from '../testing/fixtures.ts'
import { hookSlots } from '../testing/hookSlots.ts'
import { Palette } from './Palette.tsx'

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('@xyflow/react', async (original) => ({
  ...(await original<typeof import('@xyflow/react')>()),
  useReactFlow: () => ({ screenToFlowPosition: () => ({ x: 800, y: 500 }) }),
}))

const viewport = { narrow: false, tight: false, noRoom: false }
vi.mock('../state/layout.ts', async (original) => ({
  ...(await original<typeof import('../state/layout.ts')>()),
  useNarrowWindow: () => viewport.narrow,
  useTightWindow: () => viewport.tight,
  useNoRoomForPanels: () => viewport.noRoom,
}))

let active: ReturnType<typeof hookSlots> | undefined
vi.mock('react', async (original) => {
  const react = await original<typeof import('react')>()
  return {
    ...react,
    useState: (initial: unknown) => active ? active.state(initial) : react.useState(initial),
    useRef: (initial: unknown) => active ? active.slot(() => ({ current: initial })) : react.useRef(initial),
  }
})

type Control = {
  'aria-label'?: string
  type?: string
  children?: unknown
  disabled?: boolean
  ref?: { current: unknown }
  onClick?: () => void
  onChange?: (event: { target: { value: string } }) => void
  onKeyDown?: (event: { key: string; defaultPrevented: boolean; altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; preventDefault: () => void }) => void
}

function palette() {
  const hooks = hookSlots()
  const draw = () => {
    vi.mocked(jsxDEV).mockClear()
    function Panel() {
      hooks.reset()
      active = hooks
      try {
        return Palette()
      } finally {
        active = undefined
      }
    }
    return renderToStaticMarkup(<Panel />)
  }
  function control(tag: string, name?: string) {
    const props = vi.mocked(jsxDEV).mock.calls
      .filter(([type]) => type === tag)
      .map(([, value]) => value as Control)
      .find((item) => name === undefined || item['aria-label'] === name || item.children === name)
    if (!props) throw new Error(`Missing ${tag} ${name ?? ''}`)
    return props
  }

  // Native buttons expose the same click action to keyboard users. Invoke that
  // action on the emitted button, as the server harness has no browser defaults.
  function activate(name: string) {
    const button = control('button', name)
    expect(button.type).toBe('button')
    expect(button.disabled).not.toBe(true)
    if (!button.onClick) throw new Error(`Missing action for ${name}`)
    button.onClick()
    return draw()
  }

  function search(value: string) {
    const input = control('input', 'Find a block')
    if (!input.onChange) throw new Error('Missing search action')
    input.onChange({ target: { value } })
    return draw()
  }

  return { draw, control, activate, search }
}

const source = node('api', 'service')
const selected = { nodes: [source.id], edges: [] }

beforeEach(async () => {
  viewport.narrow = false
  viewport.tight = false
  viewport.noRoom = false
  useDiagram.setState(createInitialState(), true)
  await useDiagram.getState().open(model([source]))
  useDiagrams.setState({ id: 'first' })
  useUi.setState({
    paletteOpen: true, paletteCompact: false, paletteNamesByHand: false, paletteNarrowRail: false,
    paletteTab: 'blocks', mapByHand: false, panelOpen: false, tab: 'review',
    selected: { nodes: [], edges: [] }, recent: [], toasts: [],
  })
})

afterEach(() => vi.unstubAllGlobals())

it('recovers from an empty search and adds the result through its named button', () => {
  const panel = palette()
  panel.draw()
  const empty = panel.search('  no-such-block  ')
  expect(empty).toContain('role="status"')
  expect(empty).toContain('no-such-block')
  expect(empty).not.toContain('aria-label="Add Database"')

  const results = panel.search('database')
  expect(results).toContain('aria-label="Add Database"')
  expect(results).not.toContain('aria-label="Add Service"')
  panel.activate('Add Database')
  const added = useDiagram.getState().model.nodes.find((block) => block.type === 'database')
  expect(added).toBeDefined()
  expect(useUi.getState().selected.nodes).toEqual([added?.id])
  expect(useDiagram.getState().model.edges).toEqual([])
})

it('restores the filter after expanding icons and clears it when opening another diagram', () => {
  const panel = palette()
  panel.draw()
  panel.search('database')

  const icons = panel.activate('Show only icons')
  expect(icons).not.toContain('aria-label="Find a block"')
  expect(icons).toContain('aria-label="Add Service"')
  const names = panel.activate('Show block names')
  expect(names).toContain('value="database"')
  expect(names).not.toContain('aria-label="Add Service"')

  useDiagrams.setState({ id: 'second' })
  panel.draw() // Apply render-time state changes before observing the next render.
  const reopened = panel.draw()
  expect(reopened).toContain('aria-label="Add Service"')
  expect(reopened).toContain('aria-label="Find a block"')
  expect(reopened).not.toContain('value="database"')
})

it.each([false, true])('can restore names and fold them again with the inspector open (compact=%s)', (compact) => {
  const panel = palette()
  viewport.tight = true
  useUi.setState({ panelOpen: true, paletteCompact: compact })
  expect(panel.draw()).not.toContain('aria-label="Find a block"')
  expect(panel.activate('Show block names')).toContain('aria-label="Find a block"')
  expect(panel.activate('Show only icons')).not.toContain('aria-label="Find a block"')

  useUi.setState({ panelOpen: false })
  expect(panel.draw()).toContain('aria-label="Find a block"')
})

it('offers the narrow rail and a way to dismiss the palette, then recovers search on reopening', () => {
  const panel = palette()
  viewport.narrow = true
  viewport.noRoom = true
  const focus = vi.fn()
  const getElementById = vi.fn((_id: string) => ({ focus }))
  vi.stubGlobal('document', { getElementById })
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => run())
  panel.draw()
  expect(panel.activate('Show only icons')).not.toContain('aria-label="Find a block"')
  expect(panel.activate('Show block names')).toContain('aria-label="Find a block"')
  expect(panel.activate('Hide the blocks panel')).toBe('')
  // The button went with the panel, so the focus goes to the one on the canvas that shows it again.
  expect(getElementById).toHaveBeenLastCalledWith('show-blocks-panel')
  expect(focus).toHaveBeenCalledOnce()

  useUi.getState().togglePalette()
  expect(panel.draw()).toContain('aria-label="Find a block"')
})

it('can be put away from its header wherever the canvas has the button to show it, and not in a wide window', () => {
  const panel = palette()
  expect(panel.draw()).not.toContain('aria-label="Hide the blocks panel"')
  viewport.noRoom = true
  expect(panel.draw()).toContain('aria-label="Hide the blocks panel"')
})

it('switches tabs by their accessible names and keeps the Blocks search when returning', () => {
  const panel = palette()
  panel.draw()
  panel.search('database')
  expect(panel.activate('Map')).toContain('aria-label="System map"')
  expect(panel.activate('Blocks')).toContain('value="database"')
})

it.each([false, true])('opens pack properties and clears the block selection (inspector open=%s)', (panelOpen) => {
  const panel = palette()
  useUi.setState({ selected, panelOpen, paletteCompact: panelOpen })
  panel.draw()
  panel.activate(panelOpen ? 'Packs' : 'change')

  expect(useUi.getState()).toMatchObject({ panelOpen: true, tab: 'properties', selected: { nodes: [], edges: [] } })
})

it('offers a joined addition and selects the new block once connected', () => {
  const panel = palette()
  useUi.setState({ selected })
  expect(panel.draw()).toContain('aria-label="Likely next"')
  panel.activate('Add Database, joined to api')

  const updated = useDiagram.getState().model
  const database = updated.nodes.find((block) => block.type === 'database')
  expect(database).toBeDefined()
  expect(updated.edges).toEqual([expect.objectContaining({ from: source.id, to: database?.id })])
  expect(useUi.getState().selected.nodes).toEqual([database?.id])

  useDiagram.setState({ model: model([node('boundary', 'group')]) })
  useUi.setState({ selected: { nodes: ['boundary'], edges: [] } })
  expect(panel.draw()).not.toContain('aria-label="Likely next"')
})

it.each([false, true])('scrolls the suggestion into view below the header (with margin=%s)', (withMargin) => {
  const panel = palette()
  useUi.setState({ selected })
  panel.draw()
  const scrollTo = vi.fn()
  const aside = panel.control('aside')
  const header = panel.control('header')
  if (!aside.ref || !header.ref) throw new Error('Missing palette elements')
  const section = { getBoundingClientRect: () => ({ top: 260 }) }
  let visible = false
  aside.ref.current = { scrollTop: 40, scrollTo, querySelector: () => visible ? section : null }
  header.ref.current = { getBoundingClientRect: () => ({ bottom: 100 }) }
  vi.stubGlobal('getComputedStyle', () => ({ marginBottom: withMargin ? '8px' : '' }))

  const cue = 'What usually comes after it is at the end of this list.'
  panel.activate(cue)
  expect(scrollTo).not.toHaveBeenCalled()
  visible = true
  panel.activate(cue)
  expect(scrollTo).toHaveBeenCalledOnce()
  expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: withMargin ? 192 : 200 }))
})

it('adds a whole starter as one change through its named button', () => {
  const panel = palette()
  useDiagram.setState({
    packs: [{
      ...core,
      starters: [
        { id: 'job', name: 'Background work', diagram: model([node('worker', 'job')]) },
        { id: 'service', name: 'Service and storage', description: 'An API and its data store', diagram: model([node('svc', 'service'), node('db', 'database')]) },
      ],
    }],
  })
  const starters = panel.draw()
  expect(starters).toContain('1 block')
  expect(starters).toContain('2 blocks')
  panel.activate('Add Service and storage')
  expect(useDiagram.getState().model.nodes.map((block) => block.type)).toEqual(['service', 'service', 'database'])
  expect(useUi.getState().selected.nodes).toHaveLength(2)
  useDiagram.getState().undo()
  expect(useDiagram.getState().model.nodes).toEqual([source])
})

it('switches palette tabs with unmodified arrow, Home, and End keys, ignoring Alt and prevented shortcuts', () => {
  const focus = vi.fn()
  vi.stubGlobal('document', { getElementById: () => ({ focus }) })
  const panel = palette()
  panel.draw()
  const tablist = panel.control('div', 'Left panel sections')
  const press = (key: string, overrides: Partial<{ defaultPrevented: boolean; altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }> = {}) => {
    const preventDefault = vi.fn()
    tablist.onKeyDown?.({ key, defaultPrevented: false, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, preventDefault, ...overrides })
    return preventDefault
  }

  expect(press('ArrowRight', { altKey: true })).not.toHaveBeenCalled()
  expect(useUi.getState().paletteTab).toBe('blocks')
  expect(press('ArrowRight', { defaultPrevented: true })).not.toHaveBeenCalled()
  expect(useUi.getState().paletteTab).toBe('blocks')
  expect(press('ArrowRight', { ctrlKey: true })).not.toHaveBeenCalled()
  expect(useUi.getState().paletteTab).toBe('blocks')

  expect(press('ArrowRight')).toHaveBeenCalledOnce()
  expect(useUi.getState().paletteTab).toBe('map')
  expect(focus).toHaveBeenCalledTimes(1)

  panel.draw()
  const mapTablist = panel.control('div', 'Left panel sections')
  const preventAltLeft = vi.fn()
  mapTablist.onKeyDown?.({ key: 'ArrowLeft', defaultPrevented: false, altKey: true, ctrlKey: false, metaKey: false, shiftKey: false, preventDefault: preventAltLeft })
  expect(preventAltLeft).not.toHaveBeenCalled()
  expect(useUi.getState().paletteTab).toBe('map')

  const preventLeft = vi.fn()
  mapTablist.onKeyDown?.({ key: 'ArrowLeft', defaultPrevented: false, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, preventDefault: preventLeft })
  expect(preventLeft).toHaveBeenCalledOnce()
  expect(useUi.getState().paletteTab).toBe('blocks')
})
