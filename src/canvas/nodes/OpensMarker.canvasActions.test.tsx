import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { loadSaved, saveSaved } from '../../io/storage.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from '../../state/diagrams.ts'
import { createInitialState, useDiagram } from '../../state/store.ts'
import { useUi } from '../../state/ui.ts'
import { node, savedWith, stored, systemRecord } from '../../testing/fixtures.ts'
import { hookSlots } from '../../testing/hookSlots.ts'
import { OpensMarker } from './OpensMarker.tsx'

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('zustand', async (original) => (await import('../../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('@xyflow/react', async (original) => ({
  ...await original<typeof import('@xyflow/react')>(),
  useViewportStore: (select: (state: { transform: number[] }) => unknown) => select({ transform: [0, 0, 1] }),
}))

let active: ReturnType<typeof hookSlots> | undefined
vi.mock('react', async (original) => {
  const react = await original<typeof import('react')>()
  return {
    ...react,
    useRef: (initial: unknown) => active ? active.slot(() => ({ current: initial })) : react.useRef(initial),
    useEffect: (effect: React.EffectCallback, deps?: React.DependencyList) =>
      active ? active.effect(effect, deps) : react.useEffect(effect, deps),
  }
})

class PointerTarget extends EventTarget {
  child?: PointerTarget
  contains(target: PointerTarget) { return target === this || target === this.child }
}

let slots: ReturnType<typeof hookSlots>
let page: EventTarget
let wrapper: PointerTarget

beforeEach(async () => {
  vi.useFakeTimers()
  page = new EventTarget()
  wrapper = new PointerTarget()
  vi.stubGlobal('document', page)
  vi.stubGlobal('Element', PointerTarget)
  slots = hookSlots()
  const entries = new Map<string, string>()
  const storage = {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => void entries.set(key, value),
    removeItem: (key: string) => void entries.delete(key),
  }
  useDiagramStorage(storage)
  useDiagram.setState(createInitialState(), true)
  useDiagrams.setState(createDiagramsState(), true)
  useUi.setState({ peekBlock: null, presenting: null, recording: false })
  const top = stored('top', 'Orders', [
    node('api', 'service'),
    { ...node('batch', 'service'), views: [{ label: 'Deployment', diagram: 'deployment' }] },
    { ...node('proxy', 'service'), opens: 'inside', standIn: { diagram: 'inside', block: 'db' } },
  ], { systemId: 'shop' })
  const inside = stored('inside', 'Inside API', [node('db', 'database')], {
    systemId: 'shop', parent: { diagramId: 'top', blockId: 'api' },
  })
  const deployment = stored('deployment', 'Deployment diagram', [], { systemId: 'shop', parent: { diagramId: 'top', blockId: 'batch' } })
  saveSaved(savedWith([top, inside, deployment], { systems: { shop: systemRecord('shop', 'Orders', 'top') } }), storage)
  useDiagrams.getState().adopt({ id: top.id, name: top.name, viewport: null, listing: [top, inside, deployment] })
  await useDiagram.getState().open(top.model)
  expect(loadSaved(storage).error).toBeUndefined()
})

afterEach(() => {
  slots.dispose()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

type MarkerControls = {
  'aria-label'?: string
  onClick: (event: { stopPropagation: () => void }) => void
  onKeyDown: (event: { key: string; stopPropagation: () => void; preventDefault: () => void }) => void
  onKeyUp: (event: { key: string; preventDefault: () => void }) => void
  onPointerEnter: (event: { pointerType: string }) => void
  onPointerLeave: (event: { pointerType: string }) => void
  onPointerDown: (event: { pointerType: string }) => void
  onPointerMove: () => void
  onPointerCancel: () => void
  onPointerUp: () => void
  ref: { current: PointerTarget }
}

function draw(id = 'api') {
  vi.mocked(jsxDEV).mockClear()
  function Marker() {
    slots.reset()
    active = slots
    try { return OpensMarker({ id }) }
    finally { active = undefined }
  }
  const html = renderToStaticMarkup(<Marker />)
  const elements = vi.mocked(jsxDEV).mock.calls.map(([tag, props]) => ({ tag, props: props as Partial<MarkerControls> }))
  const button = elements.find(({ tag, props }) => tag === 'button' && props.onPointerDown)?.props
  const span = elements.find(({ tag, props }) => tag === 'span' && props.onPointerEnter)?.props
  if (!button || !span?.ref) throw new Error(`Expected a marker for "${id}"`)
  span.ref.current = wrapper
  slots.commit()
  return { html, button: button as MarkerControls, span: span as MarkerControls }
}

const touch = { pointerType: 'touch' }
const mouse = { pointerType: 'mouse' }

it.each(['onPointerMove', 'onPointerUp', 'onPointerCancel'] as const)('allows a tap after a hold interrupted by %s', async (interrupt) => {
  const { button, span } = draw()
  span.onPointerEnter(touch)
  button.onPointerDown(touch)
  button[interrupt]()
  vi.runAllTimers()
  expect(useUi.getState().peekBlock).toBeNull()
  button.onClick({ stopPropagation: vi.fn() })
  await vi.waitFor(() => expect(useDiagrams.getState().id).toBe('inside'))
})

it('keeps a touch preview open through lift, then allows a slow mouse click to enter', async () => {
  const { button } = draw()
  button.onPointerDown(touch)
  vi.runAllTimers()
  button.onPointerUp()
  draw().span.onPointerLeave(touch)
  button.onClick({ stopPropagation: vi.fn() })
  expect(useDiagrams.getState().id).toBe('top')
  expect(useUi.getState().peekBlock).toBe('api')

  button.onPointerDown(mouse)
  vi.runAllTimers()
  button.onClick({ stopPropagation: vi.fn() })
  await vi.waitFor(() => expect(useDiagrams.getState().id).toBe('inside'))
  expect(useUi.getState().peekBlock).toBeNull()
})

it('cancels a pending hover on leave or unmount, and cancels dismissal when the mouse returns', () => {
  const { span } = draw()
  span.onPointerEnter(mouse)
  span.onPointerLeave(mouse)
  vi.runAllTimers()
  expect(useUi.getState().peekBlock).toBeNull()

  span.onPointerEnter(mouse)
  vi.runAllTimers()
  const preview = draw()
  preview.span.onPointerLeave(mouse)
  preview.span.onPointerEnter(mouse)
  vi.runAllTimers()
  expect(useUi.getState().peekBlock).toBe('api')
  preview.span.onPointerLeave(mouse)
  vi.runAllTimers()
  expect(useUi.getState().peekBlock).toBeNull()

  draw().span.onPointerEnter(mouse)
  slots.dispose()
  vi.runAllTimers()
  expect(useUi.getState().peekBlock).toBeNull()
})

it('opens named views with a click or Space and closes them on an outside press', () => {
  draw('batch').button.onClick({ stopPropagation: vi.fn() })
  let preview = draw('batch')
  expect(preview.html).toContain('aria-expanded="true"')
  expect(preview.html).toContain('Deployment diagram')
  expect(useDiagrams.getState().id).toBe('top')
  wrapper.child = new PointerTarget()
  for (const target of [wrapper.child, new PointerTarget()]) {
    const event = new Event('pointerdown')
    Object.defineProperty(event, 'target', { value: target })
    page.dispatchEvent(event)
    expect(useUi.getState().peekBlock).toBe(target === wrapper.child ? 'batch' : null)
  }

  preview = draw('batch')
  const preventDefault = vi.fn()
  preview.button.onKeyDown({ key: ' ', preventDefault, stopPropagation: vi.fn() })
  preview.button.onKeyUp({ key: ' ', preventDefault })
  expect(preventDefault).toHaveBeenCalledTimes(2)
  expect(draw('batch').html).toContain('aria-expanded="true"')
})

it('explains when the original block or its diagram goes missing', () => {
  expect(draw('proxy').button['aria-label']).toContain('is drawn in full')
  useDiagrams.setState({ missingOriginals: ['proxy'] })
  expect(draw('proxy').button['aria-label']).toBe('The block this stands for is no longer in "Inside API"')
  useDiagrams.setState({ listing: [] })
  expect(draw('proxy').button['aria-label']).toBe('The diagram this opens is not in this browser')
})
