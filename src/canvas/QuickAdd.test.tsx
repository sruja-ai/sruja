import { renderToStaticMarkup } from 'react-dom/server'
import { jsxDEV } from 'react/jsx-dev-runtime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PackManifest } from '../packs/types.ts'
import { core } from '../packs/core/manifest.ts'
import { NOTE_TYPE } from '../model/notes.ts'
import { installCatalog } from '../i18n/catalog.ts'
import { useLocale } from '../i18n/localeStore.ts'
import { esMessages } from '../i18n/messages.es.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import type { QuickAdd as QuickAddRequest } from '../state/ui.ts'
import { hookSlots } from '../testing/hookSlots.ts'
import { model, node } from '../testing/fixtures.ts'
import { CANVAS_ADD_BUTTON_ID, canvasAddRequests } from './CanvasAdd.tsx'

const slots = vi.hoisted(() => ({ current: null as ReturnType<typeof hookSlots> | null }))
const focusMock = vi.hoisted(() => ({
  showAdded: vi.fn(),
}))

// Synchronous server rendering exercises the loaded catalogue.
vi.mock('../panels/lazyPart.ts', async () => {
  const { Palette } = await import('../panels/Palette.tsx')
  return { lazyPart: () => Palette }
})
vi.mock('../panels/TypeHints.tsx', async () => ({
  TypeHints: (await import('../panels/TypeSuggestions.tsx')).TypeSuggestions,
}))
vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('react', async (original) => {
  const actual = await original<typeof import('react')>()
  return {
    ...actual,
    useState: (initial: unknown) => slots.current!.state(initial),
    useEffect: (effect: () => void | (() => void), deps?: readonly unknown[]) => slots.current!.effect(effect, deps),
    useLayoutEffect: (effect: () => void | (() => void), deps?: readonly unknown[]) => slots.current!.effect(effect, deps),
    useMemo: <T,>(fn: () => T, deps: readonly unknown[]) => {
      const box = slots.current!.memo({ run: fn, value: undefined as T | undefined, done: false }, deps)
      if (!box.done) {
        box.value = box.run()
        box.done = true
      }
      return box.value as T
    },
    useRef: (initial: unknown) => slots.current!.slot(() => ({ current: initial })),
  }
})
vi.mock('@xyflow/react', async (original) => ({
  ...(await original<typeof import('@xyflow/react')>()),
  useReactFlow: () => ({
    getNode: () => ({ id: 'new', position: { x: 0, y: 0 }, measured: { width: 160, height: 60 } }),
    getViewport: () => ({ x: 0, y: 0, zoom: 1 }),
    setCenter: vi.fn(),
  }),
}))
vi.mock('./focus.ts', async (original) => ({
  ...(await original<typeof import('./focus.ts')>()),
  showAdded: focusMock.showAdded,
}))

import { QuickAdd } from './QuickAdd.tsx'

const customPack: PackManifest = {
  id: 'custom',
  name: 'Custom blocks',
  version: '1.0.0',
  description: 'Custom block types for this diagram.',
  rules: [],
  palette: [
    {
      type: 'billingLedger',
      label: 'Billing ledger',
      category: 'Custom',
      colour: '#4f6bed',
      extends: 'database',
      description: 'Append-only ledger of customer charges.',
    },
  ],
}

type MockElement = { tag: string; props: Record<string, unknown> }

function renderQuickAdd() {
  slots.current!.reset()
  vi.mocked(jsxDEV).mockClear()
  const html = renderToStaticMarkup(<QuickAdd />)
  const calls = vi.mocked(jsxDEV).mock.calls.map(([tag, props]) => ({ tag: String(tag), props: (props ?? {}) as Record<string, unknown> }))
  slots.current!.commit()
  return { html, calls }
}

function findInput(calls: readonly MockElement[]) {
  const input = calls.find((call) => call.tag === 'input' && call.props.id === 'quick-add-search')
  if (!input) throw new Error('Missing #quick-add-search input')
  return input.props as {
    value: string
    role: string
    'aria-controls': string
    'aria-activedescendant'?: string
    onChange: (event: { target: { value: string } }) => void
    onKeyDown: (event: { key: string; preventDefault: () => void }) => void
  }
}

function nameInput() {
  const input = renderQuickAdd().calls.find(call => call.tag === 'input' && call.props.id === 'quick-add-name')
  if (!input) throw new Error('Missing name field')
  return input.props as {
    value: string
    onChange: (event: { target: { value: string } }) => void
    onKeyDown: (event: { key: string; nativeEvent: { isComposing: boolean }; preventDefault: () => void }) => void
  }
}

function confirmName(value: string, isComposing = false) {
  nameInput().onChange({ target: { value } })
  nameInput().onKeyDown({ key: 'Enter', nativeEvent: { isComposing }, preventDefault: vi.fn() })
}

function findOptions(calls: readonly MockElement[]) {
  return calls.filter((call) => call.tag === 'li' && call.props.role === 'option').map((call) => call.props as {
    id: string
    draggable: boolean
    onClick: () => void
    onPointerMove: (event: { clientX: number; clientY: number }) => void
    'aria-selected': boolean
    onDragStart: (event: { preventDefault: () => void; dataTransfer: { setData: (t: string, v: string) => void; effectAllowed: string } }) => void
    onDragEnd: (event: { dataTransfer: { dropEffect: string } }) => void
  })
}

function pressList(calls: readonly MockElement[]) {
  const preventDefault = vi.fn()
  const list = calls.find((call) => call.tag === 'ul' && call.props.id === 'quick-add-list')
  ;(list!.props as { onMouseDown: (event: { preventDefault: () => void }) => void }).onMouseDown({ preventDefault })
  return preventDefault
}

describe('QuickAdd', () => {
  const searchFocus = vi.fn()
  const addButtonFocus = vi.fn()
  const canvasFocus = vi.fn()
  const emptyButtonFocus = vi.fn()
  const listeners = new Map<string, EventListener>()
  const frames: Array<() => void> = []

  beforeEach(() => {
    slots.current = hookSlots()
    addButtonFocus.mockClear()
    canvasFocus.mockClear()
    searchFocus.mockClear()
    emptyButtonFocus.mockClear()
    focusMock.showAdded.mockClear()
    listeners.clear()
    frames.length = 0

    vi.stubGlobal('window', { innerWidth: 1280, innerHeight: 800 })
    vi.stubGlobal('requestAnimationFrame', (cb: () => void) => {
      frames.push(cb)
      return frames.length
    })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    class MockNode {}
    class MockElement extends MockNode {}
    vi.stubGlobal('Node', MockNode)
    vi.stubGlobal('Element', MockElement)
    vi.stubGlobal('document', {
      addEventListener: (type: string, handler: EventListener) => listeners.set(type, handler),
      removeEventListener: (type: string) => listeners.delete(type),
      getElementById: (id: string) => {
        if (id === CANVAS_ADD_BUTTON_ID) return { focus: addButtonFocus }
        if (id === 'quick-add-search') return { focus: searchFocus }
        if (id === 'empty-add-block') return { focus: emptyButtonFocus }
        return null
      },
      querySelector: (selector: string) => (selector === '.app__canvas' ? { focus: canvasFocus } : null),
    })

    const initial = createInitialState()
    useDiagram.setState({
      ...initial,
      model: model([node('api', 'service')]),
      packs: [core, customPack],
    })
    useUi.setState({
      quickAdd: null,
      viewOnly: false,
      dragging: null,
      recent: [],
      selected: { nodes: [], edges: [] },
    })
  })

  afterEach(() => {
    slots.current?.dispose()
    vi.unstubAllGlobals()
  })

  it('commits a named sketch and its incoming line together, even for a name that matches a type', () => {
    useUi.setState({ quickAdd: { x: 40, y: 40, query: 'D', sketch: true, connectFrom: 'api' } })
    expect(nameInput().value).toBe('D')
    confirmName('   ')
    confirmName('Database', true)
    expect(useDiagram.getState().model.nodes).toHaveLength(1)
    confirmName(' Database ')
    const saved = useDiagram.getState().model
    const added = saved.nodes.at(-1)!
    expect(added).toMatchObject({ type: 'unclassified', name: 'Database' })
    expect(saved.edges).toMatchObject([{ from: 'api', to: added.id }])
    useDiagram.getState().undo()
    expect(useDiagram.getState().model.nodes).toHaveLength(1)
    expect(useDiagram.getState().model.edges).toHaveLength(0)
    useDiagram.getState().redo()
    expect(useDiagram.getState().model).toEqual(saved)
    useDiagram.getState().changeBlockType(added.id, 'database')
    expect(useDiagram.getState().model.nodes.at(-1)).toMatchObject({ id: added.id, type: 'database', name: 'Database' })
    expect(useDiagram.getState().model.edges).toEqual(saved.edges)
    useDiagram.getState().undo()
    expect(useDiagram.getState().model).toEqual(saved)
  })

  it('offers one matching type, waits for acceptance and keeps the choice through renaming', () => {
    useUi.setState({ quickAdd: { x: 40, y: 40, query: 'Orders', sketch: true, connectFrom: 'api' } })
    const suggestion = () => renderQuickAdd().calls.find(call => call.props.id === 'quick-add-suggestion')
    expect(suggestion()).toBeUndefined()
    nameInput().onChange({ target: { value: 'Orders API' } })
    expect(suggestion()?.props.children).toBe('Use Service')
    nameInput().onChange({ target: { value: 'Orders DB' } })
    expect(suggestion()?.props.children).toBe('Use Database')
    ;(suggestion()!.props.onClick as () => void)()
    expect(nameInput().value).toBe('Orders DB')
    expect(useDiagram.getState().model.nodes).toHaveLength(1)
    nameInput().onChange({ target: { value: 'Orders Queue' } })
    expect(suggestion()).toBeUndefined()
    confirmName('Orders Queue')
    const saved = useDiagram.getState().model
    expect(saved.nodes.at(-1)).toMatchObject({ name: 'Orders Queue', type: 'database' })
    expect(saved.edges).toMatchObject([{ from: 'api', to: saved.nodes.at(-1)!.id }])
    useDiagram.getState().undo()
    expect(useDiagram.getState().model.nodes).toHaveLength(1)
  })

  it('does not override a type already chosen by dropping a block', () => {
    useUi.setState({ quickAdd: { x: 0, y: 0, query: 'Orders DB', sketch: true, placeAt: { x: 200, y: 100 }, droppedType: 'queue' } })
    expect(renderQuickAdd().html).not.toContain('quick-add-suggestion')
    confirmName('Orders DB')
    expect(useDiagram.getState().model.nodes.at(-1)).toMatchObject({ name: 'Orders DB', type: 'queue' })
  })

  it('keeps weak and ambiguous matches quiet and honours custom labels', () => {
    useUi.setState({ quickAdd: { x: 0, y: 0, query: 'Storefront', sketch: true, placeAt: { x: 200, y: 100 } } })
    expect(renderQuickAdd().html).not.toContain('quick-add-suggestion')
    nameInput().onChange({ target: { value: 'Redis' } })
    expect(renderQuickAdd().html).not.toContain('quick-add-suggestion')
    nameInput().onChange({ target: { value: 'Billing ledger' } })
    expect(renderQuickAdd().html).toContain('Use Billing ledger')
  })

  it('filters out suggestions that the active packs cannot create', () => {
    useDiagram.setState({ packs: [customPack] })
    useUi.setState({ quickAdd: { x: 0, y: 0, query: 'Orders DB', sketch: true, placeAt: { x: 200, y: 100 } } })
    expect(renderQuickAdd().html).not.toContain('quick-add-suggestion')
  })

  it('preserves a name through type selection and never saves a generated name', () => {
    useUi.setState({ quickAdd: { x: 40, y: 40, query: 'Orders', sketch: true, placeAt: { x: 200, y: 100 } } })
    const button = renderQuickAdd().calls.find(call => call.props.id === 'quick-add-types')!
    ;(button.props.onClick as () => void)()
    findInput(renderQuickAdd().calls).onChange({ target: { value: 'database' } })
    findInput(renderQuickAdd().calls).onKeyDown({ key: 'Enter', preventDefault: vi.fn() })
    expect(nameInput().value).toBe('Orders')
    expect(useDiagram.getState().model.nodes).toHaveLength(1)
    confirmName('Orders')
    expect(useDiagram.getState().model.nodes.at(-1)).toMatchObject({ name: 'Orders', type: 'database' })
  })

  it('keeps a name when backing out of the catalogue opened after slash and when choosing a note', () => {
    useUi.setState({ quickAdd: { x: 40, y: 40, query: '', placeAt: { x: 400, y: 100 } } })
    findInput(renderQuickAdd().calls).onKeyDown({ key: 'Enter', preventDefault: vi.fn() })
    nameInput().onChange({ target: { value: 'Consider retries' } })
    const browse = () => {
      const button = renderQuickAdd().calls.find(call => call.props.id === 'quick-add-types')!
      ;(button.props.onClick as () => void)()
    }
    browse()
    findInput(renderQuickAdd().calls).onKeyDown({ key: 'Escape', preventDefault: vi.fn() })
    expect(nameInput().value).toBe('Consider retries')
    browse()
    findInput(renderQuickAdd().calls).onChange({ target: { value: 'note' } })
    findInput(renderQuickAdd().calls).onKeyDown({ key: 'Enter', preventDefault: vi.fn() })
    expect(useDiagram.getState().model.nodes.at(-1)).toMatchObject({ name: 'Consider retries', type: NOTE_TYPE })
  })

  it('shows the full catalogue including custom blocks on blank search and filters by query', () => {
    const request: QuickAddRequest = { x: 16, y: 64, query: '', placeAt: { x: 300, y: 200 } }
    canvasAddRequests.add(request)
    useUi.setState({ quickAdd: request })

    const first = renderQuickAdd()
    const options = findOptions(first.calls)
    const expectedCount = (core.palette?.filter((e) => !e.baseOnly).length ?? 0) + 1
    expect(options).toHaveLength(expectedCount)
    expect(first.html.split('role="listbox"')[1]?.split('</ul>')[0]).not.toContain('<button')
    expect(first.html).toContain('Billing ledger')
    expect(first.html).toContain('Custom')

    const input = findInput(first.calls)
    expect(input.role).toBe('combobox')
    expect(input['aria-controls']).toBe('quick-add-list')
    expect(input['aria-activedescendant']).toBe('quick-add-option-0')

    input.onChange({ target: { value: 'ledger' } })
    const filtered = renderQuickAdd()
    expect(findOptions(filtered.calls)).toHaveLength(1)
    expect(filtered.html).toContain('Billing ledger')
  })

  it('supports keyboard browsing (ArrowDown, Home, End) and Enter placement at visible canvas center', () => {
    const request: QuickAddRequest = { x: 16, y: 64, query: '', placeAt: { x: 400, y: 300 } }
    canvasAddRequests.add(request)
    useUi.setState({ quickAdd: request })

    let view = renderQuickAdd()
    findInput(view.calls).onKeyDown({ key: 'End', preventDefault: vi.fn() })
    view = renderQuickAdd()
    const lastIndex = findOptions(view.calls).length - 1
    expect(findInput(view.calls)['aria-activedescendant']).toBe(`quick-add-option-${lastIndex}`)

    findInput(view.calls).onKeyDown({ key: 'Home', preventDefault: vi.fn() })
    view = renderQuickAdd()
    expect(findInput(view.calls)['aria-activedescendant']).toBe('quick-add-option-0')

    findInput(view.calls).onKeyDown({ key: 'Enter', preventDefault: vi.fn() })
    expect(useDiagram.getState().model.nodes.length).toBe(1)
    confirmName('Orders')
    expect(useDiagram.getState().model.nodes.length).toBe(2)
    expect(focusMock.showAdded).toHaveBeenCalledOnce()
    expect(useUi.getState().quickAdd).toBeNull()
    expect(useUi.getState().recent.length).toBe(1)
    expect(canvasFocus).toHaveBeenCalledOnce()
    expect(canvasAddRequests.has(request)).toBe(false)
  })

  it('returns focus to the Add button on Escape when opened from CanvasAdd', () => {
    const request: QuickAddRequest = { x: 16, y: 64, query: '', placeAt: { x: 300, y: 200 } }
    canvasAddRequests.add(request)
    useUi.setState({ quickAdd: request })

    const view = renderQuickAdd()
    findInput(view.calls).onKeyDown({ key: 'Escape', preventDefault: vi.fn() })

    expect(useUi.getState().quickAdd).toBeNull()
    expect(addButtonFocus).toHaveBeenCalledOnce()
    expect(canvasAddRequests.has(request)).toBe(false)
  })

  it('keeps outside-click ignoring the Add button itself while closing on other outside clicks', () => {
    const request: QuickAddRequest = { x: 16, y: 64, query: '', placeAt: { x: 300, y: 200 } }
    canvasAddRequests.add(request)
    useUi.setState({ quickAdd: request })
    renderQuickAdd()

    const onPointerDown = listeners.get('pointerdown')
    expect(onPointerDown).toBeDefined()

    const addTarget = Object.assign(new globalThis.Element(), {
      closest: (selector: string) => (selector === `#${CANVAS_ADD_BUTTON_ID}` ? {} : null),
    })
    onPointerDown!({ target: addTarget } as unknown as Event)
    expect(useUi.getState().quickAdd).toBe(request)

    const outsideTarget = Object.assign(new globalThis.Element(), { closest: () => null })
    onPointerDown!({ target: outsideTarget } as unknown as Event)
    expect(useUi.getState().quickAdd).toBeNull()
  })

  it('closes a CanvasAdd QuickAdd when viewOnly becomes true, but preserves empty-canvas QuickAdd', () => {
    const request: QuickAddRequest = { x: 16, y: 64, query: '', placeAt: { x: 300, y: 200 } }
    canvasAddRequests.add(request)
    useUi.setState({ quickAdd: request, viewOnly: true })
    renderQuickAdd()
    expect(useUi.getState().quickAdd).toBeNull()

    slots.current = hookSlots()
    const emptyReq: QuickAddRequest = { x: 300, y: 200, query: '', placeAt: { x: 300, y: 200 }, fromEmptyCanvas: true }
    useUi.setState({ quickAdd: emptyReq, viewOnly: true })
    const emptyView = renderQuickAdd()
    expect(useUi.getState().quickAdd).toBe(emptyReq)

    findOptions(emptyView.calls)[0]!.onClick()
    expect(useUi.getState().viewOnly).toBe(true)
    confirmName('Orders')
    expect(useUi.getState().viewOnly).toBe(false)
    expect(useDiagram.getState().model.nodes.length).toBe(2)
  })

  it('returns focus to #empty-add-block on Escape for empty-canvas QuickAdd', () => {
    const emptyReq: QuickAddRequest = { x: 300, y: 200, query: '', placeAt: { x: 300, y: 200 }, fromEmptyCanvas: true }
    useUi.setState({ quickAdd: emptyReq })
    const view = renderQuickAdd()

    findInput(view.calls).onKeyDown({ key: 'Escape', preventDefault: vi.fn() })
    for (const run of frames) run()

    expect(useUi.getState().quickAdd).toBeNull()
    expect(emptyButtonFocus).toHaveBeenCalledOnce()
    expect(addButtonFocus).not.toHaveBeenCalled()
  })

  it('supports drag from non-connected results using the palette drag protocol and keeps connected quick-add non-draggable', () => {
    const request: QuickAddRequest = { x: 16, y: 64, query: '', placeAt: { x: 300, y: 200 } }
    useUi.setState({ quickAdd: request })
    let view = renderQuickAdd()
    const option = findOptions(view.calls)[0]!
    expect(option.draggable).toBe(true)

    const setData = vi.fn()
    const dataTransfer = { setData, effectAllowed: '', dropEffect: 'move' }
    option.onDragStart({ preventDefault: vi.fn(), dataTransfer })
    expect(setData).toHaveBeenCalledWith('application/reactflow', expect.any(String))
    expect(dataTransfer.effectAllowed).toBe('move')
    expect(useUi.getState().dragging).toBe(setData.mock.calls[0]?.[1])

    for (const run of frames) run()
    view = renderQuickAdd()
    expect(view.html).toContain('quick-add is-dragging')

    option.onDragEnd({ dataTransfer })
    expect(useUi.getState().dragging).toBeNull()
    expect(useUi.getState().quickAdd).toBeNull()
    expect(searchFocus).not.toHaveBeenCalled()

    // Cancelled drag leaves QuickAdd open, with the keys back in its search box.
    slots.current = hookSlots()
    frames.length = 0
    useUi.setState({ quickAdd: request, dragging: null })
    const cancelView = renderQuickAdd()
    const cancelOption = findOptions(cancelView.calls)[0]!
    cancelOption.onDragStart({ preventDefault: vi.fn(), dataTransfer: { setData: vi.fn(), effectAllowed: '' } })
    cancelOption.onDragEnd({ dataTransfer: { dropEffect: 'none' } })
    expect(useUi.getState().dragging).toBeNull()
    expect(useUi.getState().quickAdd).toBe(request)
    expect(searchFocus).toHaveBeenCalledOnce()
    // The browser starts a drag only when the press keeps its default.
    expect(pressList(cancelView.calls)).not.toHaveBeenCalled()

    // Connected quick-add keeps drag disabled so connections are not silently lost.
    slots.current = hookSlots()
    useUi.setState({ quickAdd: { x: 150, y: 30, query: '', connectFrom: 'api' } })
    const connected = renderQuickAdd()
    expect(findOptions(connected.calls)[0]?.draggable).toBe(false)
    expect(connected.html).toContain('Joined from')
  })

  it('changes the active option when the pointer moves, not when the list scrolls under it', () => {
    useUi.setState({ quickAdd: { x: 16, y: 64, query: '', placeAt: { x: 300, y: 200 } } })
    const activeId = () => findInput(renderQuickAdd().calls)['aria-activedescendant']
    const moveOver = (index: number, clientY: number) => findOptions(renderQuickAdd().calls)[index]!.onPointerMove({ clientX: 40, clientY })

    moveOver(2, 100)
    expect(activeId()).toBe('quick-add-option-0')
    moveOver(2, 101)
    expect(activeId()).toBe('quick-add-option-2')
    findInput(renderQuickAdd().calls).onKeyDown({ key: 'ArrowDown', preventDefault: vi.fn() })
    moveOver(5, 101)
    expect(activeId()).toBe('quick-add-option-3')
  })

  it('speaks Spanish when the language is, and keeps the blocks it lists as written', () => {
    installCatalog('es', esMessages)
    useLocale.setState({ locale: 'es' })
    vi.stubGlobal('window', { innerWidth: 1280, innerHeight: 800 })
    useUi.setState({ quickAdd: { x: 240, y: 64, query: '', placeAt: { x: 300, y: 200 } } })
    const view = renderQuickAdd()

    expect(view.html).toContain('aria-label="Añadir un bloque"')
    expect(view.html).toContain('placeholder="Añadir un bloque"')
    expect(view.html).toContain('aria-label="Buscar un bloque para añadir"')
    expect(view.html).toContain('aria-label="Bloques"')
    expect(view.html).toContain('Explorar categorías')
    expect(view.html).toContain('arrastrar para colocar')
    // An empty answer is chrome and is said in Spanish; the blocks are the packs' own words, in every language.
    findInput(view.calls).onChange({ target: { value: 'zzz' } })
    const empty = renderQuickAdd()
    expect(empty.html).toContain('Ningún bloque coincide con &quot;zzz&quot;.')
    useUi.setState({ quickAdd: null })
  })

  it('opens the full Palette browser from Browse categories, carries over the query, returns on Quick search, and dismisses with Escape', () => {
    const request: QuickAddRequest = { x: 240, y: 64, query: '', placeAt: { x: 300, y: 200 } }
    canvasAddRequests.add(request)
    useUi.setState({ quickAdd: request })
    vi.stubGlobal('window', { innerWidth: 320, innerHeight: 600 })

    let view = renderQuickAdd()
    findInput(view.calls).onChange({ target: { value: 'ledger' } })
    view = renderQuickAdd()

    const browseButton = view.calls.find((call) => call.tag === 'button' && call.props.id === 'quick-add-browse')
    expect(browseButton).toBeDefined()
    ;(browseButton!.props as { onClick: () => void }).onClick()

    const browsing = renderQuickAdd()
    expect(browsing.html).toContain('quick-add quick-add--browse')
    expect(browsing.html).toContain('aria-label="Browse block categories"')
    expect(browsing.html).toContain('value="ledger"')
    expect(browsing.html).toContain('Billing ledger')
    // Narrow viewport clamps width inside the 320px window.
    expect(browsing.html).toContain('width:304px')
    expect(browsing.html).toContain('left:8px')

    // Back to quick search returns to the compact input.
    const back = browsing.calls.find((call) => call.tag === 'button' && call.props['aria-label'] === 'Back to quick search')
    expect(back).toBeDefined()
    ;(back!.props as { onClick: () => void }).onClick()
    const compact = renderQuickAdd()
    expect(compact.html).toContain('id="quick-add-search"')

    // Re-open browse and dismiss with Escape from inside Palette.
    ;(compact.calls.find((call) => call.tag === 'button' && call.props.id === 'quick-add-browse')!.props as { onClick: () => void }).onClick()
    const reopened = renderQuickAdd()
    const aside = reopened.calls.find((call) => call.tag === 'aside')
    ;(aside!.props as { onKeyDown: (event: { key: string; preventDefault: () => void; stopPropagation: () => void }) => void }).onKeyDown({
      key: 'Escape',
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    })
    expect(useUi.getState().quickAdd).toBeNull()
    expect(addButtonFocus).toHaveBeenCalledOnce()
    expect(canvasAddRequests.has(request)).toBe(false)
  })
  describe('the blocks the dot offers to join', () => {
    afterEach(() => {
      // The light on the connection just made outlives a test, and the ui store here is the file's own.
      useUi.setState({ flashEdge: null })
    })

    /** The dot's box: opened from `api`, with whatever drawing the test seeds. */
    const askedFrom = (seed = model([node('api', 'service'), node('db', 'database')])) => {
      useDiagram.setState({ model: seed })
      const request: QuickAddRequest = { x: 16, y: 64, query: '', connectFrom: 'api', askExisting: true }
      useUi.setState({ quickAdd: request })
      return renderQuickAdd()
    }

    it('lists the joinable blocks and starts on the first of them', () => {
      const view = askedFrom()
      expect(view.html).toContain('Existing blocks')
      expect(findOptions(view.calls).map((option) => option.id)).toContain('quick-add-existing-0')
      expect(findInput(view.calls)['aria-activedescendant']).toBe('quick-add-existing-0')
    })

    it('has no nested buttons, and a press on the list keeps the focus in the search box', () => {
      const view = askedFrom()
      expect(view.html.split('role="listbox"')[1]?.split('</ul>')[0]).not.toContain('<button')
      expect(pressList(view.calls)).toHaveBeenCalledOnce()
    })

    it('joins the existing block that is clicked', () => {
      findOptions(askedFrom().calls)[0]!.onClick()
      expect(useDiagram.getState().model.edges[0]).toMatchObject({ from: 'api', to: 'db' })
      expect(useUi.getState().quickAdd).toBeNull()
    })

    it('can name a new neighbour when the connection search has no match', () => {
      const view = askedFrom()
      findInput(view.calls).onChange({ target: { value: 'Order sync XQ42' } })
      findInput(renderQuickAdd().calls).onKeyDown({ key: 'Enter', preventDefault: vi.fn() })
      expect(nameInput().value).toBe('Order sync XQ42')
      confirmName('Order sync XQ42')
      expect(useDiagram.getState().model.nodes.at(-1)).toMatchObject({ name: 'Order sync XQ42', type: 'unclassified' })
      expect(useDiagram.getState().model.edges[0]?.from).toBe('api')
    })

    it('joins the block chosen, lights the new line, and closes', () => {
      const view = askedFrom()
      findInput(view.calls).onKeyDown({ key: 'Enter', preventDefault: vi.fn() })
      const edges = useDiagram.getState().model.edges
      expect(edges).toHaveLength(1)
      expect(edges[0]).toMatchObject({ from: 'api', to: 'db' })
      expect(useUi.getState().flashEdge).toBe(edges[0]!.id)
      expect(useUi.getState().quickAdd).toBeNull()
    })

    it('keeps the palette first for the hotkey box, so Enter still adds a block', () => {
      useDiagram.setState({ model: model([node('api', 'service'), node('db', 'database')]) })
      const request: QuickAddRequest = { x: 16, y: 64, query: '', connectFrom: 'api' }
      useUi.setState({ quickAdd: request })
      const view = renderQuickAdd()
      expect(findInput(view.calls)['aria-activedescendant']).toBe('quick-add-option-0')
      findInput(view.calls).onKeyDown({ key: 'Enter', preventDefault: vi.fn() })
      confirmName('Orders')
      expect(useDiagram.getState().model.nodes.length).toBe(3)
    })

    it('resets to the first palette result when a hotkey filter is cleared', () => {
      useDiagram.setState({ model: model([node('api', 'service'), node('db', 'database')]) })
      useUi.setState({ quickAdd: { x: 16, y: 64, query: '', connectFrom: 'api' } })
      findInput(renderQuickAdd().calls).onChange({ target: { value: 's' } })
      const filtered = findInput(renderQuickAdd().calls)
      expect(filtered['aria-activedescendant']).toBe('quick-add-option-0')
      filtered.onChange({ target: { value: '' } })
      findInput(renderQuickAdd().calls).onKeyDown({ key: 'Enter', preventDefault: vi.fn() })
      confirmName('Orders')
      expect(useDiagram.getState().model.nodes).toHaveLength(3)
    })

    it('announces the list as expanded when only an existing name matches', () => {
      const view = askedFrom(model([node('api', 'service'), node('custom-db-42', 'database')]))
      findInput(view.calls).onChange({ target: { value: 'custom-db-42' } })
      expect(findInput(renderQuickAdd().calls)).toMatchObject({ 'aria-expanded': true, 'aria-activedescendant': 'quick-add-existing-0' })
    })

    it('adds a block from the dot when the only other block is a note', () => {
      const view = askedFrom(model([node('api', 'service'), node('scrawl', NOTE_TYPE)]))
      expect(findInput(view.calls)['aria-activedescendant']).toBe('quick-add-option-0')
      findInput(view.calls).onKeyDown({ key: 'Enter', preventDefault: vi.fn() })
      confirmName('Orders')
      expect(useDiagram.getState().model.nodes).toHaveLength(3)
    })

    it('never offers a note among the blocks to join', () => {
      const view = askedFrom(model([node('api', 'service'), node('db', 'database'), node('scrawl', NOTE_TYPE)]))
      const existing = findOptions(view.calls).filter((option) => String(option.id).startsWith('quick-add-existing'))
      expect(existing).toHaveLength(1)
    })

    it('keeps the box open, and lights nothing, when the two are joined already', () => {
      useDiagram.setState({ model: model([node('api', 'service'), node('db', 'database')]) })
      useDiagram.getState().addConnection('api', 'db')
      const request: QuickAddRequest = { x: 16, y: 64, query: '', connectFrom: 'api', askExisting: true }
      useUi.setState({ quickAdd: request })
      const view = renderQuickAdd()
      findInput(view.calls).onKeyDown({ key: 'Enter', preventDefault: vi.fn() })
      expect(useDiagram.getState().model.edges).toHaveLength(1)
      expect(useUi.getState().quickAdd).not.toBeNull()
      expect(useUi.getState().flashEdge).toBeNull()
    })
  })
})
