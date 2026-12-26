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
import type { PaletteProps } from './Palette.tsx'

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('@xyflow/react', async (original) => ({
  ...(await original<typeof import('@xyflow/react')>()),
  useReactFlow: () => ({
    screenToFlowPosition: () => ({ x: 800, y: 500 }),
    getNode: () => ({ id: 'new', position: { x: 0, y: 0 }, measured: { width: 160, height: 60 } }),
    getViewport: () => ({ x: 0, y: 0, zoom: 1 }),
    setCenter: vi.fn(),
  }),
}))

let active: ReturnType<typeof hookSlots> | undefined
vi.mock('react', async (original) => {
  const react = await original<typeof import('react')>()
  return {
    ...react,
    useState: (initial: unknown) => (active ? active.state(initial) : react.useState(initial)),
    useRef: (initial: unknown) => (active ? active.slot(() => ({ current: initial })) : react.useRef(initial)),
    useMemo: <T,>(fn: () => T, deps: readonly unknown[]) => {
      if (!active) return react.useMemo(fn, deps)
      const box = active.memo({ run: fn, value: undefined as T | undefined, done: false }, deps)
      if (!box.done) {
        box.value = box.run()
        box.done = true
      }
      return box.value as T
    },
    useEffect: (effect: () => void | (() => void), deps?: readonly unknown[]) => (active ? active.effect(effect, deps) : react.useEffect(effect, deps)),
  }
})

type Control = {
  'aria-label'?: string
  type?: string
  children?: unknown
  disabled?: boolean
  draggable?: boolean
  ref?: { current: unknown }
  onClick?: () => void
  onChange?: (event: { target: { value: string } }) => void
  onKeyDown?: (event: { key: string; preventDefault: () => void; stopPropagation: () => void }) => void
  onDragStart?: (event: { preventDefault: () => void; dataTransfer: { setData: (type: string, value: string) => void; effectAllowed: string } }) => void
  onDragEnd?: (event: { dataTransfer: { dropEffect: string } }) => void
}

function palette(props: PaletteProps = {}) {
  const hooks = hookSlots()
  const draw = () => {
    vi.mocked(jsxDEV).mockClear()
    function Panel() {
      hooks.reset()
      active = hooks
      try {
        return Palette(props)
      } finally {
        active = undefined
      }
    }
    const html = renderToStaticMarkup(<Panel />)
    hooks.commit()
    return html
  }
  function control(tag: string, name?: string) {
    const propsFound = vi.mocked(jsxDEV).mock.calls
      .filter(([type]) => type === tag)
      .map(([, value]) => value as Control)
      .find((item) => name === undefined || item['aria-label'] === name || item.children === name)
    if (!propsFound) throw new Error(`Missing ${tag} ${name ?? ''}`)
    return propsFound
  }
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
  return { draw, control, activate, search, dispose: () => hooks.dispose() }
}

const source = node('api', 'service')
const selected = { nodes: [source.id], edges: [] }

beforeEach(async () => {
  useDiagram.setState(createInitialState(), true)
  await useDiagram.getState().open(model([source]))
  useDiagrams.setState({ id: 'first' })
  useUi.setState({
    panelOpen: false,
    tab: 'review',
    selected: { nodes: [], edges: [] },
    recent: [],
    toasts: [],
    dragging: null,
  })
})

afterEach(() => vi.unstubAllGlobals())

it('recovers from an empty search, adds the result through its named button, and closes the popover', () => {
  const onClose = vi.fn()
  const panel = palette({ onClose })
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
  expect(onClose).toHaveBeenCalledOnce()
})

it('clears the filter when opening another diagram', () => {
  const panel = palette()
  panel.draw()
  panel.search('database')
  expect(panel.draw()).toContain('value="database"')

  useDiagrams.setState({ id: 'second' })
  panel.draw()
  const reopened = panel.draw()
  expect(reopened).toContain('aria-label="Add Service"')
  expect(reopened).not.toContain('value="database"')
})

it('opens pack properties, clears the block selection, and closes the popover', () => {
  const onClose = vi.fn()
  const panel = palette({ onClose })
  useUi.setState({ selected, panelOpen: false })
  panel.draw()
  panel.activate('change')

  expect(useUi.getState()).toMatchObject({ panelOpen: true, tab: 'properties', selected: { nodes: [], edges: [] } })
  expect(onClose).toHaveBeenCalledOnce()
})

it('offers a joined addition, selects the new block once connected, and closes', () => {
  const onClose = vi.fn()
  const panel = palette({ onClose })
  useUi.setState({ selected })
  expect(panel.draw()).toContain('aria-label="Likely next"')
  panel.activate('Add Database, joined to api')

  const updated = useDiagram.getState().model
  const database = updated.nodes.find((block) => block.type === 'database')
  expect(database).toBeDefined()
  expect(updated.edges).toEqual([expect.objectContaining({ from: source.id, to: database?.id })])
  expect(useUi.getState().selected.nodes).toEqual([database?.id])
  expect(onClose).toHaveBeenCalledOnce()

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
  aside.ref.current = { scrollTop: 40, scrollTo, querySelector: () => (visible ? section : null) }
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

it('adds a whole starter as one undoable change and closes', () => {
  const onClose = vi.fn()
  const panel = palette({ onClose })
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
  expect(onClose).toHaveBeenCalledOnce()
  useDiagram.getState().undo()
  expect(useDiagram.getState().model.nodes).toEqual([source])
})

it('supports Back to quick search, Close blocks, and Escape dismissal', () => {
  const onBack = vi.fn()
  const onClose = vi.fn()
  const onDismiss = vi.fn()
  const panel = palette({ onBack, onClose, onDismiss })
  panel.draw()

  panel.activate('Back to quick search')
  expect(onBack).toHaveBeenCalledOnce()

  panel.activate('Close blocks')
  expect(onDismiss).toHaveBeenCalledTimes(1)

  const preventDefault = vi.fn()
  const stopPropagation = vi.fn()
  panel.control('aside').onKeyDown?.({ key: 'Escape', preventDefault, stopPropagation })
  expect(preventDefault).toHaveBeenCalledOnce()
  expect(stopPropagation).toHaveBeenCalledOnce()
  expect(onDismiss).toHaveBeenCalledTimes(2)
  expect(onClose).not.toHaveBeenCalled()
})

it('supports dragging blocks via application/reactflow, notifies host drag state, and closes only on drop', () => {
  const onClose = vi.fn()
  const onDragStateChange = vi.fn()
  const panel = palette({ onClose, onDragStateChange })
  panel.draw()
  const item = panel.control('li')
  expect(item.draggable).toBe(true)

  const setData = vi.fn()
  const dataTransfer = { setData, effectAllowed: '', dropEffect: 'move' }
  item.onDragStart?.({ preventDefault: vi.fn(), dataTransfer })
  expect(setData).toHaveBeenCalledWith('application/reactflow', 'service')
  expect(dataTransfer.effectAllowed).toBe('move')
  expect(useUi.getState().dragging).toBe('service')
  expect(onDragStateChange).toHaveBeenLastCalledWith(true)

  item.onDragEnd?.({ dataTransfer: { dropEffect: 'none' } })
  expect(useUi.getState().dragging).toBeNull()
  expect(onDragStateChange).toHaveBeenLastCalledWith(false)
  expect(onClose).not.toHaveBeenCalled()

  item.onDragStart?.({ preventDefault: vi.fn(), dataTransfer })
  item.onDragEnd?.({ dataTransfer: { dropEffect: 'move' } })
  expect(useUi.getState().dragging).toBeNull()
  expect(useUi.getState().recent).toContain('service')
  expect(onClose).toHaveBeenCalledOnce()
})

it('joins additions and disables drag when connectFrom is provided', () => {
  const onClose = vi.fn()
  const panel = palette({ connectFrom: source.id, onClose })
  panel.draw()
  expect(panel.control('li').draggable).toBe(false)

  panel.activate('Add Database')
  const updated = useDiagram.getState().model
  const db = updated.nodes.find((block) => block.type === 'database')
  expect(db).toBeDefined()
  expect(updated.edges).toEqual([expect.objectContaining({ from: source.id, to: db?.id })])
  expect(onClose).toHaveBeenCalledOnce()
})
