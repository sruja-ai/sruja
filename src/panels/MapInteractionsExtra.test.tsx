import * as diagrams from '../state/diagrams.ts'
import { hookSlots } from '../testing/hookSlots.ts'
import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { MapPanel } from './MapPanel.tsx'
import { loadSaved, NOT_KEPT, saveSaved } from '../io/storage.ts'
import { createDiagramsState, useDiagrams } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { node, savedWith, stored, systemRecord } from '../testing/fixtures.ts'

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

let active: ReturnType<typeof hookSlots> | undefined
vi.mock('react', async (original) => {
  const react = await original<typeof import('react')>()
  return { ...react, useState: (initial: unknown) => active ? active.state(initial) : react.useState(initial) }
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

type Control = {
  className?: string
  title?: string
  children?: string
  ref?: { current: unknown }
  onClick: (event: { stopPropagation: () => void }) => void
  onKeyDown: (event: { key: string; stopPropagation: () => void; currentTarget?: { value: string } }) => void
}

function control(className: string, matches: (props: Control) => boolean = () => true) {
  const props = vi.mocked(jsxDEV).mock.calls.map(([, value]) => value as Control)
    .find((item) => item.className?.split(' ').includes(className) && matches(item))
  if (!props) throw new Error(`Missing ${className}`)
  return props
}

function setup(open = 'top') {
  const top = stored('top', 'Orders', [node('api', 'service')], { systemId: 'shop' })
  const child = stored('child', 'Service', [node('db', 'database')], { systemId: 'shop', parent: { diagramId: 'top', blockId: 'api' } })
  const leaf = stored('leaf', 'Database', [], { systemId: 'shop', parent: { diagramId: 'child', blockId: 'db' } })
  const saved = savedWith([top, child, leaf], { systems: { shop: systemRecord('shop', 'Orders', 'top') }, open })
  const entries = new Map<string, string>()
  let refuseWrites = false
  const storage = {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (refuseWrites) throw new Error('Storage is full')
      entries.set(key, value)
    },
    removeItem: (key: string) => void entries.delete(key),
  }
  useDiagram.setState(createInitialState(), true)
  diagrams.useDiagramStorage(storage)
  expect(saveSaved(saved, storage)).toBe(true)
  useDiagrams.setState(createDiagramsState(), true)
  useUi.setState({ mapFolded: {}, deleting: null, selected: { nodes: [], edges: [] }, toasts: [] })

  const state = hookSlots()
  const draw = (diagrams = loadSaved(storage).saved?.diagrams) => {
    vi.mocked(jsxDEV).mockClear()
    function Panel() {
      state.reset()
      active = state
      try {
        return MapPanel({ diagrams, focus: open })
      } finally {
        active = undefined
      }
    }
    return renderToStaticMarkup(<Panel />)
  }
  const event = { stopPropagation: vi.fn() }
  const trigger = (name: string) => control('map-tree__more', (props) => props.title === `Actions for ${name}`).onClick(event)
  const choose = (label: string) => control('map-tree__menu-item', (props) => props.children === label).onClick(event)
  return { draw, trigger, choose, event, storage, saved, refuseWrites: (refuse: boolean) => { refuseWrites = refuse } }
}

it('toggles the selected menu and returns focus on Escape through either handler', () => {
  const { draw, trigger, event } = setup()
  draw()
  trigger('Service')
  expect(draw()).toContain('aria-label="Actions for Service"')
  trigger('Service')
  expect(draw()).not.toContain('role="menu"')

  for (const className of ['map-tree__menu', 'map-tree']) {
    trigger('Service')
    draw()
    const focus = vi.fn()
    const querySelector = vi.fn(() => ({ focus }))
    vi.stubGlobal('CSS', { escape: (id: string) => id })
    control('map-tree').ref!.current = { querySelector }
    control(className).onKeyDown({ key: 'Escape', ...event })
    expect(querySelector).toHaveBeenCalledExactlyOnceWith('li[data-id="child"] > .map-tree__line')
    expect(focus).toHaveBeenCalledOnce()
    expect(draw()).not.toContain('role="menu"')
  }
})

it('closes the menu without reopening the current diagram', () => {
  const { draw, trigger, choose } = setup()
  const open = vi.spyOn(useDiagrams.getState(), 'open')
  draw()
  trigger('Orders')
  const rootMenu = draw()
  expect(rootMenu).toContain('aria-label="Actions for Orders"')
  expect(rootMenu).not.toContain('Delete diagram')
  expect(rootMenu).not.toContain('Show block in parent')
  choose('Open')
  expect(open).not.toHaveBeenCalled()
  expect(draw()).not.toContain('role="menu"')
})

it.each([
  { from: 'top', to: 'child', label: 'Open', action: 'open', selected: [] },
  { from: 'child', to: 'top', label: 'Show block in parent', action: 'showBlockInParent', selected: ['api'] },
] as const)('closes after a storage error during $label and lets the user retry', async ({ from, to, label, action, selected }) => {
  const { draw, trigger, choose, refuseWrites, storage } = setup(from)
  await useDiagrams.getState().open(from)
  const navigate = vi.spyOn(useDiagrams.getState(), action)

  refuseWrites(true)
  draw()
  trigger('Service')
  draw()
  choose(label)
  await navigate.mock.results[0]?.value
  expect(navigate).toHaveBeenCalledExactlyOnceWith('child')
  expect(useDiagrams.getState().id).toBe(from)
  expect(loadSaved(storage).saved?.open).toBe(from)
  expect(useUi.getState().toasts).toEqual(expect.arrayContaining([expect.objectContaining({ message: NOT_KEPT })]))
  expect(draw()).not.toContain('role="menu"')

  refuseWrites(false)
  trigger('Service')
  draw()
  choose(label)
  await navigate.mock.results[1]?.value
  expect(navigate).toHaveBeenCalledTimes(2)
  expect(useDiagrams.getState().id).toBe(to)
  expect(loadSaved(storage).saved?.open).toBe(to)
  expect(useUi.getState().selected.nodes).toEqual(selected)
  expect(draw()).not.toContain('role="menu"')
})

it('cancels a rename without writing, then retries a refused write from the menu', () => {
  const { draw, trigger, choose, event, refuseWrites, storage } = setup()
  const rename = vi.spyOn(useDiagrams.getState(), 'rename')
  const savedName = () => loadSaved(storage).saved?.diagrams.find((diagram) => diagram.id === 'child')?.name
  const edit = (key: string) => {
    trigger('Service')
    draw()
    choose('Rename')
    const editing = draw()
    expect(editing).not.toContain('role="menu"')
    expect(editing).toContain('id="map-rename-child"')
    control('map-tree__rename').onKeyDown({ key, currentTarget: { value: ' Checkout ' }, ...event })
    expect(draw()).not.toContain('map-tree__rename')
  }

  draw()
  edit('Escape')
  expect(rename).not.toHaveBeenCalled()
  expect(savedName()).toBe('Service')

  refuseWrites(true)
  edit('Enter')
  expect(rename).toHaveBeenCalledExactlyOnceWith('Checkout', 'child')
  expect(savedName()).toBe('Service')
  expect(useUi.getState().toasts.at(-1)?.message).toBe(NOT_KEPT)

  refuseWrites(false)
  edit('Enter')
  expect(savedName()).toBe('Checkout')
})

it('ignores deletion for a row missing from storage, then counts the restored subtree', () => {
  const { draw, trigger, choose, saved, storage } = setup()
  expect(saveSaved({ ...saved, diagrams: saved.diagrams.filter(({ id }) => id === 'top') }, storage)).toBe(true)
  draw(saved.diagrams)
  trigger('Service')
  draw(saved.diagrams)
  choose('Delete diagram')
  expect(useUi.getState().deleting).toBeNull()
  expect(draw(saved.diagrams)).not.toContain('role="menu"')

  expect(saveSaved(saved, storage)).toBe(true)
  diagrams.useDiagramStorage(storage)
  draw()
  trigger('Service')
  draw()
  choose('Delete diagram')
  expect(useUi.getState().deleting).toEqual({ kind: 'diagram', diagramId: 'child', name: 'Service', diagrams: 2 })
  expect(loadSaved(storage).saved?.diagrams.map(({ id }) => id)).toEqual(saved.diagrams.map(({ id }) => id))
  expect(draw()).not.toContain('role="menu"')
})
