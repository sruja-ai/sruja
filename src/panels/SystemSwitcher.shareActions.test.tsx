import { loadSaved, saveSaved } from '../io/storage.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { savedWith, stored, systemRecord } from '../testing/fixtures.ts'
import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { label, panelTest, type Control } from '../testing/panelTest.ts'
import { useUi } from '../state/ui.ts'
import { SystemSwitcher } from './SystemSwitcher.tsx'

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  ...(await import('../testing/panelTest.ts')).panelReactHooks(() => panel.slots(), { ref: true }),
}))

const afterTrigger = { current: null as HTMLButtonElement | null }
const panel = panelTest(() => renderToStaticMarkup(<SystemSwitcher focusAfterRemoval={afterTrigger} />), { nameOf: menuName, beforeEffects: attachFocusTargets })
const { draw, click } = panel

type MenuControl = Control & {
  role?: string
  ref?: { current: unknown }
}

function attachFocusTargets() {
  const items = new Map<string, FocusTarget>()
  for (const [tag, raw] of vi.mocked(jsxDEV).mock.calls) {
    const props = raw as MenuControl
    if (tag === 'button' && props.ref) props.ref.current = triggerRemoved ? null : trigger
    if (tag === 'button' && (props.role === 'menuitem' || props.role === 'menuitemradio')) {
      const name = menuName(props)
      items.set(name, menuItems.get(name) ?? new FocusTarget())
    }
    if (tag === 'div' && props.ref) {
      props.ref.current = { querySelectorAll: () => [...items.values()], contains: (target: unknown) => target === inside }
    }
  }
  menuItems = items
}

function menuName(props: MenuControl) {
  const children = props.children
  if (props.role === 'menuitemradio' && Array.isArray(children)) return label(children[0])
  return label(children).trim()
}

class FocusTarget extends EventTarget {
  focus() { page.activeElement = this }
  select = vi.fn()
}

const body = new FocusTarget()
const trigger = new FocusTarget()
/** Whether the bar has taken the switcher away, as it does when the system gets the name of its root diagram. */
let triggerRemoved = false
const events = new EventTarget()
const page = Object.assign(new EventTarget(), { body, activeElement: body })
let menuItems = new Map<string, FocusTarget>()
const inside = new FocusTarget()
const outside = new FocusTarget()

function menuControl(role: string) {
  const entry = vi.mocked(jsxDEV).mock.calls.find(([, props]) => (props as MenuControl).role === role)
  if (!entry) throw new Error(`Missing ${role}`)
  return entry[1] as {
    onKeyDown: (event: {
      key: string
      preventDefault: () => void
      stopPropagation: () => void
      currentTarget: { value: string }
    }) => void
  }
}

function key(role: string, name: string, value = '') {
  const preventDefault = vi.fn()
  const stopPropagation = vi.fn()
  menuControl(role).onKeyDown({ key: name, currentTarget: { value }, preventDefault, stopPropagation })
  return { html: draw(), preventDefault, stopPropagation }
}

function nameBox(label: string) {
  const entry = vi.mocked(jsxDEV).mock.calls.find(([tag, props]) => tag === 'input' && (props as Control)['aria-label'] === label)
  if (!entry) throw new Error(`Missing input: ${label}`)
  const props = entry[1] as {
    onKeyDown: (event: { key: string; stopPropagation: () => void; currentTarget: { value: string } }) => void
    onFocus: (event: { currentTarget: FocusTarget }) => void
  }
  return props
}

function enterName(field: string, key: string, value: string) {
  nameBox(field).onKeyDown({ key, currentTarget: { value }, stopPropagation: () => {} })
  return draw()
}

function pointer(target: FocusTarget) {
  const event = new Event('pointerdown')
  Object.defineProperty(event, 'target', { value: target })
  page.dispatchEvent(event)
}

const entries = new Map<string, string>()
const storage = {
  getItem: (key: string) => entries.get(key) ?? null,
  setItem: (key: string, value: string) => void entries.set(key, value),
  removeItem: (key: string) => void entries.delete(key),
}

beforeEach(() => {
  panel.reset()
  vi.useFakeTimers()
  page.activeElement = body
  triggerRemoved = false
  menuItems = new Map()
  vi.stubGlobal('document', page)
  vi.stubGlobal('window', Object.assign(events, { setTimeout }))
  vi.stubGlobal('Node', FocusTarget)
  entries.clear()
  saveSaved(savedWith([
    stored('orders', 'Orders', [], { systemId: 'orders-system' }),
    stored('payments', 'Payments', [], { systemId: 'payments-system' }),
  ], {
    open: 'orders',
    systems: {
      'orders-system': systemRecord('orders-system', 'Orders', 'orders'),
      'payments-system': systemRecord('payments-system', 'Payments', 'payments'),
    },
  }), storage)
  useDiagramStorage(storage)
  useDiagram.setState(createInitialState(), true)
  useDiagrams.setState({ ...createDiagramsState(), id: 'orders' }, true)
  useUi.setState({ viewOnly: false, overview: false, presenting: null, movingInto: null, deleting: null })
})

afterEach(() => {
  panel.dispose()
  vi.runOnlyPendingTimers()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('wraps menu focus, handles Home and End, and restores the trigger on keyboard dismissal', () => {
  draw()
  expect(click('System: Orders')).toContain('aria-expanded="true"')
  expect(page.activeElement).toBe(menuItems.get('Orders'))
  expect(key('menu', 'ArrowUp').preventDefault).toHaveBeenCalledOnce()
  expect(page.activeElement).toBe(menuItems.get('Delete system'))
  key('menu', 'ArrowDown')
  expect(page.activeElement).toBe(menuItems.get('Orders'))
  key('menu', 'End')
  expect(page.activeElement).toBe(menuItems.get('Delete system'))
  key('menu', 'Home')
  expect(page.activeElement).toBe(menuItems.get('Orders'))
  expect(key('menu', 'a').preventDefault).not.toHaveBeenCalled()
  expect(key('menu', 'Tab').html).toContain('aria-expanded="false"')
  page.activeElement = body
  vi.runOnlyPendingTimers()
  expect(page.activeElement).toBe(trigger)

  click('System: Orders')
  expect(key('menu', 'Escape').html).toContain('aria-expanded="false"')
  page.activeElement = outside
  vi.runOnlyPendingTimers()
  expect(page.activeElement).toBe(outside)
})

it('cancels a draft name from the input or outside and saves a fresh rename on Enter', () => {
  draw()
  click('System: Orders')
  expect(click('Rename system')).toContain('New name for Orders')
  nameBox('New name for Orders').onFocus({ currentTarget: inside })
  expect(inside.select).toHaveBeenCalled()
  expect(enterName('New name for Orders', 'x', 'Draft')).toContain('New name for Orders')
  expect(enterName('New name for Orders', 'Escape', 'Draft')).toContain('Rename system')
  expect(page.activeElement).toBe(menuItems.get('Orders'))

  click('Rename system')
  pointer(inside)
  expect(draw()).toContain('New name for Orders')
  pointer(outside)
  expect(draw()).toContain('aria-expanded="false"')
  expect(loadSaved(storage).saved?.systems['orders-system']?.name).toBe('Orders')

  click('System: Orders')
  click('Rename system')
  page.activeElement = inside
  expect(enterName('New name for Orders', 'Enter', '  Fulfillment  ')).toContain('System: Fulfillment')
  events.dispatchEvent(Object.assign(new Event('keyup'), { key: 'x' }))
  expect(page.activeElement).toBe(inside)
  events.dispatchEvent(Object.assign(new Event('keyup'), { key: 'Enter' }))
  expect(page.activeElement).toBe(trigger)
  expect(loadSaved(storage).saved?.systems['orders-system']?.name).toBe('Fulfillment')
})

it('gives the focus to the control named for it when a rename takes the switcher away', () => {
  const diagramName = new FocusTarget()
  afterTrigger.current = diagramName as unknown as HTMLButtonElement
  draw()
  click('System: Orders')
  click('Rename system')
  triggerRemoved = true
  enterName('New name for Orders', 'Enter', 'Orders overview')
  page.activeElement = body
  vi.runOnlyPendingTimers()

  expect(page.activeElement).toBe(diagramName)
})

it('switches systems, selects the right diagram to move, and asks before deletion', async () => {
  draw()
  click('System: Orders')
  click('Payments')
  await vi.waitFor(() => expect(draw()).toContain('System: Payments'))
  expect(useUi.getState().overview).toBe(true)

  click('System: Payments')
  expect(click('Move into a system…')).toContain('aria-expanded="false"')
  expect(useUi.getState().movingInto).toEqual({ childId: 'payments' })
  click('System: Payments')
  expect(click('Delete system')).toContain('aria-expanded="false"')
  expect(useUi.getState().deleting).toEqual({
    kind: 'system', systemId: 'payments-system', name: 'Payments', diagrams: 1,
  })
  expect(loadSaved(storage).saved?.systems['payments-system']).toBeDefined()
})

it.each(['Move into a system…', 'Delete system'])('hands the focus to the switcher before “%s” opens its dialog, and leaves it to the dialog afterwards', (item) => {
  const heldAtOpening: unknown[] = []
  const stop = useUi.subscribe((state, previous) => {
    if (state.deleting !== previous.deleting || state.movingInto !== previous.movingInto) heldAtOpening.push(page.activeElement)
  })
  draw()
  click('System: Orders')
  click(item)
  stop()
  expect(heldAtOpening).toHaveLength(1)
  expect(heldAtOpening[0]).toBe(trigger)

  // The dialog has the focus by the time the key that chose the item is let go.
  page.activeElement = inside
  events.dispatchEvent(Object.assign(new Event('keyup'), { key: 'Enter' }))
  vi.runOnlyPendingTimers()
  expect(page.activeElement).toBe(inside)
})

it('creates a system with the submitted name', async () => {
  draw()
  click('System: Orders')
  expect(click('New system')).toContain('Name of the new system')
  expect(enterName('Name of the new system', 'Enter', 'Shipping')).toContain('aria-expanded="false"')
  await vi.waitFor(() => expect(draw()).toContain('System: Shipping'))
})
