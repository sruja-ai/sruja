import { ReactFlowProvider, type NodeProps } from '@xyflow/react'
import type { HTMLAttributes, KeyboardEvent, MouseEvent, PointerEvent, ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { saveSaved, type StorageLike } from '../io/storage.ts'
import { spotOf } from '../model/playback.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from '../state/diagrams.ts'
import { goingInto, leaveDiagram, openFromMarker, present, presentFlow, recordBackUp, stageWhileAway, stepPresentation, useStage } from '../state/playback.ts'
import { LONG_PRESS, PEEK_DELAY } from '../state/peek.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node, savedWith, stored, systemRecord } from '../testing/fixtures.ts'
import { BlockNode } from './nodes/BlockNode.tsx'
import { OpensMarker } from './nodes/OpensMarker.tsx'
import type { BlockFlowNode } from './toFlow.ts'
import { useCanvasClicks } from './useCanvasClicks.ts'

vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

const home = () => stored('home', 'Payments', [], {
  systemId: 'system',
  model: {
    ...model([{ ...node('api', 'service'), opens: 'detail' }, node('db', 'database'), node('memo', 'note')], [edge('api', 'db')]),
    flows: [
      { id: 'pay', name: 'Payment', steps: [
        { id: 'start', type: 'process', nodes: ['api'], caption: 'Accept payment' },
        { id: 'save', type: 'process', nodes: ['db'], caption: 'Save payment' },
      ] },
      { id: 'short', name: 'Overview', steps: [{ id: 'one', type: 'process', nodes: ['api'], caption: 'Overview', into: true }] },
      { id: 'deep', name: 'Details', steps: [
        { id: 'parent', type: 'process', nodes: ['api'], caption: 'Receive' },
        { id: 'inside', type: 'process', nodes: ['check'], caption: 'Validate', diagram: 'detail' },
      ] },
    ],
  },
})

beforeEach(async () => {
  const entries = new Map<string, string>()
  const storage: StorageLike = {
    getItem: key => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    removeItem: key => void entries.delete(key),
  }
  const parent = home()
  const child = stored('detail', 'API details', [node('check', 'service'), node('log', 'service')], {
    systemId: 'system', parent: { diagramId: 'home', blockId: 'api' },
  })
  const saved = savedWith([parent, child], { systems: { system: systemRecord('system', 'Payments', 'home') } })
  useDiagramStorage(storage)
  saveSaved(saved, storage)
  useUi.setState(useUi.getInitialState(), true)
  useDiagram.setState(createInitialState(), true)
  useDiagrams.setState(createDiagramsState(), true)
  useDiagrams.getState().adopt({ id: parent.id, name: parent.name, viewport: null, listing: saved.diagrams.map(({ id, name, savedAt }) => ({ id, name, savedAt })) })
  await useDiagram.getState().open(parent.model)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

// Read the callbacks React receives on one render. The browser smoke test exercises native dispatch.
function capture<T>(read: () => T): T {
  let result: T
  function Probe() {
    result = read()
    return null
  }
  renderToStaticMarkup(<ReactFlowProvider><Probe /></ReactFlowProvider>)
  return result!
}

const ui = useUi.getState
const diagrams = useDiagrams.getState
const stage = () => capture(useStage)!
const event = () => ({ stopPropagation: vi.fn(), preventDefault: vi.fn() })
const click = (id: string, shiftKey = false) => capture(useCanvasClicks).onNodeClick({ shiftKey } as MouseEvent, { id })

it('never records into another flow after undoing a brief during focus selection', () => {
  const { model, addBrief, undo } = useDiagram.getState()
  useUi.setState({ flowId: addBrief(undefined, true), recording: true })
  undo()
  click('db')
  expect(useDiagram.getState().model.flows).toEqual(model.flows)
  expect(ui().recording).toBe(false)
})

function marker() {
  const wrap = capture(() => OpensMarker({ id: 'api' }))!
  const button = wrap.props.children[0] as ReactElement<HTMLAttributes<HTMLButtonElement>>
  return { button: button.props, wrap: wrap.props as HTMLAttributes<HTMLSpanElement> }
}

describe('opening detail during presentation', () => {
  it('reserves both clicks before a double-click, then advances only on a plain block', async () => {
    present('pay')
    const block = capture(() => BlockNode({ id: 'api', selected: false, data: { questions: null } } as unknown as NodeProps<BlockFlowNode>))!
    click('api')
    expect(stage().frame.caption).toBe('Accept payment')
    click('api')
    expect(ui().presenting?.index).toBe(0)
    block.props.onDoubleClick()
    await vi.waitFor(() => expect(ui().presenting?.away?.by).toBe('presenter'))
    expect(diagrams().id).toBe('detail')
    expect(stageWhileAway(ui().presenting!)?.frame.caption).toBe('Accept payment')
    await leaveDiagram()
    expect(diagrams().id).toBe('home')
    const spot = spotOf(useDiagram.getState().model, stage().frame)
    expect(spot.lit).toEqual(new Set(['api']))
    expect(spot.dimmedBlocks.has('db')).toBe(true)
    expect(spot.dimmedLinks.has('api->db')).toBe(true)
    click('db')
    expect(stage().frame.caption).toBe('Save payment')
    click('db')
    expect(stage().frame.whole).toBe(true)
  })

  it('keeps a single-step story on its caption after the marker opens and returns', async () => {
    present('pay')
    click('db')
    presentFlow('short')
    expect(goingInto(ui().presenting!, stage())).toBe('api')
    const { button } = marker()
    const press = event()
    button.onClick!(press as unknown as MouseEvent<HTMLButtonElement>)
    button.onDoubleClick!(press as unknown as MouseEvent<HTMLButtonElement>)
    expect(press.stopPropagation).toHaveBeenCalledTimes(2)
    await vi.waitFor(() => expect(ui().presenting?.away?.by).toBe('presenter'))
    await leaveDiagram()
    expect(stage().frame.caption).toBe('Overview')
    expect(goingInto(ui().presenting!, stage())).toBeNull()
  })

  it('keeps deliberate advance to an authored child step distinct from inspecting the same child', async () => {
    present('deep')
    click('api')
    expect(stage().frame.caption).toBe('Receive')
    await stepPresentation('next')
    expect(diagrams().id).toBe('detail')
    expect(ui().presenting?.away?.by).toBe('step')
    expect(stage().frame.caption).toBe('Validate')
    expect(stage().frame.lit).toEqual(new Set(['check']))
    await stepPresentation('back')
    expect(diagrams().id).toBe('home')
    expect(stage().frame.caption).toBe('Receive')
  })
})

describe('marker gestures', () => {
  it('previews on Space without passing a key or click through to the story', () => {
    present('pay')
    const { button } = marker()
    const key = { ...event(), key: ' ' }
    button.onKeyDown!(key as unknown as KeyboardEvent<HTMLButtonElement>)
    button.onKeyUp!(key as unknown as KeyboardEvent<HTMLButtonElement>)
    expect(key.preventDefault).toHaveBeenCalledTimes(2)
    expect(key.stopPropagation).toHaveBeenCalledOnce()
    expect(ui().peekBlock).toBe('api')
    expect(ui().presenting).toMatchObject({ index: 0, away: null })
  })

  it('swallows the click after a long touch, but lets the next tap open detail', async () => {
    present('pay')
    const { wrap, button } = marker()
    const touch = { pointerType: 'touch' } as PointerEvent<HTMLButtonElement>
    vi.useFakeTimers()
    wrap.onPointerEnter!(touch)
    button.onPointerDown!(touch)
    vi.advanceTimersByTime(PEEK_DELAY)
    expect(ui().peekBlock).toBeNull()
    vi.advanceTimersByTime(LONG_PRESS - PEEK_DELAY)
    button.onPointerUp!(touch)
    wrap.onPointerLeave!(touch)
    button.onClick!(event() as unknown as MouseEvent<HTMLButtonElement>)
    expect(ui().peekBlock).toBe('api')
    expect(diagrams().id).toBe('home')
    vi.useRealTimers()
    button.onPointerDown!(touch)
    button.onPointerUp!(touch)
    button.onClick!(event() as unknown as MouseEvent<HTMLButtonElement>)
    expect(ui().peekBlock).toBeNull()
    await vi.waitFor(() => expect(ui().presenting?.away?.by).toBe('presenter'))
  })

  it('cancels a preview when the mouse leaves or a touch moves or is cancelled', () => {
    vi.useFakeTimers()
    const { wrap, button } = marker()
    const mouse = { pointerType: 'mouse' } as PointerEvent<HTMLSpanElement>
    wrap.onPointerEnter!(mouse)
    wrap.onPointerLeave!(mouse)
    vi.advanceTimersByTime(PEEK_DELAY)
    expect(ui().peekBlock).toBeNull()
    const touch = { pointerType: 'touch' } as PointerEvent<HTMLButtonElement>
    button.onPointerDown!(touch)
    button.onPointerMove!(touch)
    vi.advanceTimersByTime(LONG_PRESS)
    expect(ui().peekBlock).toBeNull()
    button.onPointerDown!(touch)
    button.onPointerCancel!(touch)
    vi.advanceTimersByTime(LONG_PRESS)
    expect(ui().peekBlock).toBeNull()
    wrap.onPointerEnter!(mouse)
    vi.advanceTimersByTime(PEEK_DELAY)
    expect(ui().peekBlock).toBe('api')
    wrap.onPointerLeave!(mouse)
    expect(ui().peekBlock).toBeNull()
  })
})

describe('clicks while editing', () => {
  it('records inside the child, including a parallel block, and plays the recording back from home', async () => {
    useUi.setState({ recording: true, flowId: 'pay' })
    click('memo')
    click('missing')
    expect(useDiagram.getState().model.flows?.[0]?.steps).toHaveLength(2)
    click('api')
    click('db', true)
    expect(useDiagram.getState().model.flows?.[0]?.steps.at(-1)?.parallel).toHaveLength(1)
    openFromMarker('api')
    await vi.waitFor(() => expect(ui().recordingContext?.stack).toHaveLength(1))
    click('check')
    click('log', true)
    await recordBackUp()
    const last = useDiagram.getState().model.flows?.[0]?.steps.at(-1)
    expect(last).toMatchObject({ diagram: 'detail', nodes: ['check'], out: true, parallel: [{ diagram: 'detail', nodes: ['log'] }] })
    present('pay')
    await stepPresentation('last')
    await stepPresentation('back')
    expect(stage().frame.lit).toEqual(new Set(['check', 'log']))
  })

  it('preserves a multi-selection in its menu, then protects the story from editing', () => {
    const { openMenu } = capture(useCanvasClicks)
    const menu = { clientX: 10, clientY: 20, preventDefault: vi.fn() }
    ui().select({ nodes: ['api', 'db'], edges: [] })
    openMenu(menu, 'node', 'api')
    expect(ui().selected.nodes).toEqual(['api', 'db'])
    openMenu(menu, 'edge', 'api->db')
    expect(ui().selected).toEqual({ nodes: [], edges: ['api->db'] })
    expect(ui().contextMenu).toEqual({ x: 10, y: 20, target: 'edge' })
    present('pay')
    openMenu(menu, 'pane')
    expect(ui().contextMenu).toBeNull()
    expect(menu.preventDefault).toHaveBeenCalledTimes(3)
  })

  it('connects only in edit mode', () => {
    useUi.setState({ tool: 'connect', viewOnly: true })
    click('api')
    expect(ui().linkFrom).toBeNull()
    useUi.setState({ viewOnly: false })
    click('api')
    expect(ui().linkFrom).toBe('api')
  })
})

describe('a click on the block the diagram is faded around', () => {
  /** Presses and clicks a block the way React Flow reports it: selected between the press and the click. */
  const pressAndClick = (id: string, fadedAround: string | null, detail = 1) => {
    const clicks = capture(() => useCanvasClicks(fadedAround))
    clicks.onPointerDownCapture()
    if (!ui().selected.nodes.includes(id)) ui().select({ nodes: [id] })
    clicks.onNodeClick({ shiftKey: false, detail } as MouseEvent, { id })
  }

  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) })
  })

  it('returns to the full diagram at once where a double-click means nothing', () => {
    useUi.setState({ viewOnly: true })
    pressAndClick('db', null)
    expect(ui().selected.nodes).toEqual(['db'])
    pressAndClick('db', 'db')
    expect(ui().selected.nodes).toEqual([])
  })

  it('moves the focus when another block is clicked', () => {
    useUi.setState({ viewOnly: true })
    pressAndClick('db', null)
    pressAndClick('api', 'db')
    vi.runAllTimers()
    expect(ui().selected.nodes).toEqual(['api'])
  })

  it('waits for a double-click while editing, and on a block that opens a diagram', () => {
    pressAndClick('db', null)
    pressAndClick('db', 'db')
    expect(ui().selected.nodes).toEqual(['db'])
    vi.runAllTimers()
    expect(ui().selected.nodes).toEqual([])

    useUi.setState({ viewOnly: true })
    pressAndClick('api', null)
    pressAndClick('api', 'api')
    expect(ui().selected.nodes).toEqual(['api'])
    vi.runAllTimers()
    expect(ui().selected.nodes).toEqual([])
  })

  it.each([
    ['on a block not yet focused', null],
    ['on the focused block', 'db'],
  ])('keeps the block selected for the rename a double-click begins %s', (_, fadedAround) => {
    if (fadedAround) ui().select({ nodes: [fadedAround] })
    pressAndClick('db', fadedAround)
    pressAndClick('db', 'db', 2)
    ui().setRenaming('db')
    vi.runAllTimers()
    expect(ui()).toMatchObject({ renaming: 'db', selected: { nodes: ['db'], edges: [] } })
  })

  it('keeps the selection while editing at working zoom, where nothing is faded', () => {
    pressAndClick('db', null)
    pressAndClick('db', null)
    vi.runAllTimers()
    expect(ui().selected.nodes).toEqual(['db'])
  })

  it('does not open the properties it would cover the full diagram with in a narrow window', () => {
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) })
    useUi.setState({ viewOnly: true, panelOpen: false })
    ui().select({ nodes: ['db'] })
    pressAndClick('db', 'db')
    vi.runAllTimers()
    expect(ui()).toMatchObject({ panelOpen: false, selected: { nodes: [], edges: [] } })
  })
})

describe('clicks in a narrow window', () => {
  const windowNarrow = (narrow: boolean) => vi.stubGlobal('window', { matchMedia: () => ({ matches: narrow }) })
  const pick = (id: string) => {
    ui().setSelected('nodes', id, true)
    click(id)
  }

  beforeEach(() => {
    vi.useFakeTimers()
    windowNarrow(true)
    useUi.setState({ panelOpen: false })
  })

  it('opens the properties of one block, and again after the panel was closed with the block still selected', () => {
    pick('db')
    vi.runAllTimers()
    expect(ui()).toMatchObject({ panelOpen: true, tab: 'properties' })
    ui().togglePanel()
    expect(ui().selected.nodes).toEqual(['db'])
    click('db')
    vi.runAllTimers()
    expect(ui().panelOpen).toBe(true)
    expect(ui().panelsChosen.panel).toBe(false)
  })

  it('opens the properties of a connection', () => {
    ui().setSelected('edges', 'api->db', true)
    capture(useCanvasClicks).onEdgeClick({} as MouseEvent, { id: 'api->db' })
    vi.runAllTimers()
    expect(ui()).toMatchObject({ panelOpen: true, tab: 'properties' })
  })

  it('opens at once where a double-click does nothing, and waits on a block that opens a diagram', () => {
    useUi.setState({ viewOnly: true })
    pick('db')
    expect(ui().panelOpen).toBe(true)
    useUi.setState({ panelOpen: false })
    ui().select({})
    pick('api')
    expect(ui().panelOpen).toBe(false)
    vi.runAllTimers()
    expect(ui().panelOpen).toBe(true)
  })

  it('leaves the tab alone when the reader opened the panel and moved on during the wait', () => {
    pick('db')
    ui().togglePanel()
    ui().setTab('flows')
    vi.runAllTimers()
    expect(ui()).toMatchObject({ panelOpen: true, tab: 'flows' })
  })

  it.each([
    ['a second block is added to the selection', () => ui().setSelected('nodes', 'api', true)],
    ['a double-click renames the block', () => ui().setRenaming('db')],
    ['a double-click opened another diagram', () => ui().select({})],
  ])('keeps the panel closed when %s', (_, next) => {
    pick('db')
    next()
    vi.runAllTimers()
    expect(ui().panelOpen).toBe(false)
  })

  it('leaves a panel hidden by hand alone in a wide window', () => {
    windowNarrow(false)
    pick('db')
    vi.runAllTimers()
    expect(ui().panelOpen).toBe(false)
  })
})
