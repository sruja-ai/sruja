import { isValidElement, type ReactNode } from 'react'
import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import { loadSaved, saveSaved, type StorageLike } from '../io/storage.ts'
import { copyText } from '../io/systemClipboard.ts'
import type { Model, Step } from '../model/types.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from '../state/diagrams.ts'
import { recordBlock } from '../state/recording.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node, savedWith, stored, systemRecord } from '../testing/fixtures.ts'
import { hookSlots } from '../testing/hookSlots.ts'
import { FlowsPanel } from './FlowsPanel.tsx'

vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('../io/systemClipboard.ts', () => ({ copyText: vi.fn() }))

let hooks: ReturnType<typeof hookSlots>
vi.mock('react', async (original) => ({
  ...await original<typeof import('react')>(),
  useState: (initial: unknown) => hooks.state(initial),
}))

type Control = {
  children?: ReactNode
  'aria-label'?: string
  'aria-pressed'?: boolean
  disabled?: boolean
  value?: string
  onClick: () => void
  onChange: (event: { target: { value: string } }) => void
  onBlur: () => void
  onKeyDown: (event: { key: string; currentTarget: { blur: () => void } }) => void
}

function words(children: ReactNode): string {
  if (typeof children === 'string') return children
  if (Array.isArray(children)) return children.map(words).join('')
  return isValidElement<{ children?: ReactNode }>(children) ? words(children.props.children) : ''
}

function draw() {
  hooks.reset()
  vi.mocked(jsxDEV).mockClear()
  return renderToStaticMarkup(<FlowsPanel />)
}

function controls(tag: string, label: string) {
  return vi.mocked(jsxDEV).mock.calls
    .filter(([type]) => type === tag)
    .map(([, props]) => props as Control)
    .filter((props) => props['aria-label'] === label || words(props.children).includes(label))
}

function control(tag: string, label: string) {
  const matches = controls(tag, label)
  expect(matches).toHaveLength(1)
  return matches[0]!
}

function click(label: string) {
  const button = control('button', label)
  expect(button.disabled).not.toBe(true)
  button.onClick()
}

function choose(label: string, value: string) {
  control('select', label).onChange({ target: { value } })
}

function type(tag: string, label: string, value: string) {
  control(tag, label).onChange({ target: { value } })
  draw()
  return control(tag, label)
}

const initialUi = useUi.getInitialState()
const request = { id: 'request', name: 'Order request' }
const answer: Step = {
  id: 'answer', type: 'response', caption: 'Reply', edge: 'request-link',
  nodes: ['api', 'db', 'worker'], failedNodes: ['db'], actor: 'Database',
  parallel: [{ id: 'audit', type: 'note', caption: '' }],
}
const step = (id: string, fields: Partial<Step> = {}): Step => ({ id, type: 'process', caption: id, ...fields })
const diagram = (...steps: Step[]): Model => ({
  ...model([
    { ...node('api', 'service'), name: 'Orders', opens: 'inside' },
    { ...node('worker', 'service'), name: 'Orders' },
    { ...node('db', 'database'), name: 'Database' },
  ], [edge('api', 'db', {}, 'request-link')]),
  flows: [{ ...request, steps }],
})

let storage: StorageLike
function keep(...diagrams: Parameters<typeof savedWith>[0]) {
  saveSaved(savedWith(diagrams, { open: useDiagrams.getState().id }), storage)
  useDiagrams.setState({ listing: diagrams.map(({ id, name, savedAt }) => ({ id, name, savedAt })) })
}

beforeEach(() => {
  vi.mocked(copyText).mockReset()
  vi.mocked(copyText).mockResolvedValue(true)
  hooks = hookSlots()
  const entries = new Map<string, string>()
  storage = {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    removeItem: (key) => void entries.delete(key),
  }
  useDiagramStorage(storage)
  useDiagrams.setState({ ...createDiagramsState(), id: 'home', name: 'Orders' }, true)
  useDiagram.setState(createInitialState(), true)
  useUi.setState(initialUi, true)
})

const liveFlows = () => useDiagram.getState().model.flows ?? []
const liveSteps = () => liveFlows()[0]?.steps ?? []

it('starts recording from an empty panel and exposes the new scenario for editing', () => {
  expect(draw()).toContain('No scenario yet')
  click('Record a scenario')
  expect(draw()).toContain('Recording. Click blocks')
  expect(useUi.getState().flowId).toBe(liveFlows()[0]?.id)
  click('Stop recording')
  expect(draw()).toContain('Nothing recorded yet')
  click('Start recording')
  expect(useUi.getState().recording).toBe(true)
})

it('switches scenarios, discards cancelled and blank names, and saves a trimmed name on Enter', () => {
  useDiagram.setState({ model: { ...diagram(answer), flows: [
    { ...request, steps: [answer] },
    { id: 'retry', name: 'Retry order', steps: [step('retry-step')] },
  ] } })
  draw()
  click('Retry order')
  hooks = hookSlots()
  draw()
  expect(control('button', 'Retry order')['aria-pressed']).toBe(true)
  const label = 'Name of the scenario'
  type('input', label, 'discard me').onKeyDown({ key: 'Escape', currentTarget: { blur: vi.fn() } })
  draw()
  control('input', label).onBlur()
  type('input', label, '   ').onBlur()
  draw()
  expect(control('input', label).value).toBe('Retry order')
  const edited = type('input', label, '  Retry the payment  ')
  edited.onKeyDown({ key: 'Enter', currentTarget: { blur: edited.onBlur } })
  expect(liveFlows().map((flow) => flow.name)).toEqual(['Order request', 'Retry the payment'])
})

it('distinguishes copying agent context from duplicating a scenario in the toolbar (#1362)', async () => {
  useDiagram.setState({ model: diagram(answer) })
  const markup = draw()
  const tools = markup.match(/<span class="flows__tools">[\s\S]*?<\/span>/)?.[0] ?? ''
  const actions = markup.match(/<div class="flows__actions">[\s\S]*?<\/div>/)?.[0] ?? ''
  const copyButton = actions.match(/<button[^>]*aria-label="Copy context for an agent"[\s\S]*?<\/button>/)?.[0] ?? ''
  const duplicateButton = tools.match(/<button[^>]*aria-label="Make a copy of this scenario"[\s\S]*?<\/button>/)?.[0] ?? ''

  expect(copyButton).toContain('title="Copy context for an agent"')
  expect(copyButton).toContain('lucide-copy"')
  expect(copyButton).toMatch(/>Copy context<\/button>$/)
  expect(duplicateButton).toContain('lucide-copy-plus')
  expect(duplicateButton).not.toContain('lucide-copy"')
  expect(actions).toContain('<span class="flows__hint" aria-hidden="true"></span>')

  for (const tip of ['Record steps', 'Present scenario', 'Show sequence', 'Make a variant', 'Duplicate scenario', 'Delete scenario']) {
    expect(tools).toContain(`data-tip="${tip}"`)
  }

  click('Copy context for an agent')
  await vi.waitFor(() => {
    expect(vi.mocked(copyText)).toHaveBeenCalledTimes(1)
  })
  expect(vi.mocked(copyText).mock.calls[0]?.[0]).toContain(`Scenario: ${request.name}`)
  expect(liveFlows()).toHaveLength(1)

  vi.mocked(copyText).mockClear()
  click('Make a copy of this scenario')
  expect(liveFlows()).toHaveLength(2)
  expect(vi.mocked(copyText)).not.toHaveBeenCalled()
})

it('clears stale keyboard focus hint when switching to a mouse click on another tool or the same tool (#1362)', () => {
  const prevNode = globalThis.Node
  const prevElement = globalThis.Element
  class FakeNode {}
  class FakeElement extends FakeNode {}
  Object.defineProperty(globalThis, 'Node', { value: FakeNode, configurable: true })
  Object.defineProperty(globalThis, 'Element', { value: FakeElement, configurable: true })

  type ToolbarProps = {
    className?: string
    onMouseOver: (event: { target: unknown }) => void
    onMouseLeave: () => void
    onPointerDown?: () => void
    onFocus: (event: { target: unknown }) => void
    onBlur: (event: { relatedTarget: unknown; currentTarget: { contains: (node: unknown) => boolean } }) => void
  }

  const makeButton = (tip: string, ariaPressed = false, focusVisible = true) => {
    const button = new FakeElement() as FakeElement & {
      closest: (selector: string) => unknown
      hasAttribute: (name: string) => boolean
      getAttribute: (name: string) => string | null
      matches: (selector: string) => boolean
    }
    button.closest = (selector) => (selector === 'button[data-tip]' ? button : null)
    button.hasAttribute = (name) => name === 'aria-pressed' && ariaPressed
    button.getAttribute = (name) => (name === 'data-tip' ? tip : null)
    button.matches = (selector) => selector === ':focus-visible' && focusVisible
    return button
  }

  const toolsProps = () => {
    const hit = vi.mocked(jsxDEV).mock.calls
      .find(([type, props]) => type === 'span' && (props as ToolbarProps).className === 'flows__tools')?.[1] as ToolbarProps | undefined
    expect(hit).toBeDefined()
    return hit!
  }
  const hintText = (markup: string) => markup.match(/<span class="flows__hint" aria-hidden="true">([^<]*)<\/span>/)?.[1] ?? ''

  try {
    useDiagram.setState({ model: diagram(answer) })
    const duplicateBtn = makeButton('Duplicate scenario', false, true)
    const recordBtnMouse = makeButton('Record steps', true, false)
    const sequenceBtn = makeButton('Show sequence', false, false)

    // 1. Keyboard Tab focuses Duplicate scenario.
    draw()
    toolsProps().onFocus({ target: duplicateBtn })
    expect(hintText(draw())).toBe('Duplicate scenario')

    // 2. Genuine Tab precedence: hovering Show sequence while Duplicate has keyboard focus keeps Duplicate.
    toolsProps().onMouseOver({ target: sequenceBtn })
    expect(hintText(draw())).toBe('Duplicate scenario')

    // 3. Mouse clicks Record (hover Record, pointerdown, blur staying inside toolbar, non-focus-visible focus, toggle recording).
    toolsProps().onMouseOver({ target: recordBtnMouse })
    toolsProps().onPointerDown?.()
    toolsProps().onBlur({ relatedTarget: recordBtnMouse, currentTarget: { contains: () => true } })
    toolsProps().onFocus({ target: recordBtnMouse })
    useUi.setState({ recording: true })
    expect(hintText(draw())).toBe('Stop recording')

    // 4. Moving the mouse to Show sequence updates the hint immediately (not stuck on Duplicate scenario).
    toolsProps().onMouseOver({ target: sequenceBtn })
    expect(hintText(draw())).toBe('Show sequence')

    // 5. Tabbing to Duplicate then clicking the already-focused Duplicate button clears focused so leaving clears the hint.
    toolsProps().onMouseLeave()
    toolsProps().onFocus({ target: duplicateBtn })
    expect(hintText(draw())).toBe('Duplicate scenario')
    toolsProps().onMouseOver({ target: duplicateBtn })
    toolsProps().onPointerDown?.()
    toolsProps().onMouseLeave()
    expect(hintText(draw())).toBe('')
  } finally {
    Object.defineProperty(globalThis, 'Node', { value: prevNode, configurable: true })
    Object.defineProperty(globalThis, 'Element', { value: prevElement, configurable: true })
  }
})

it('copies a scenario, creates a different ending, and falls back when the selected scenario is deleted', () => {
  useDiagram.setState({ model: diagram(answer) })
  draw()
  click('Make a copy of this scenario')
  expect(liveFlows()[1]?.steps.map((own) => own.caption)).toEqual(['Reply'])
  click('Make a variant: the same steps, then a different ending')
  expect(draw()).toContain('Record what happens instead')
  expect(liveFlows().find((flow) => flow.id === useUi.getState().flowId)?.base).toBe(request.id)
  click('Delete this scenario. The diagram is not changed.')
  draw()
  expect(controls('button', request.name).find((button) => button['aria-pressed'])).toBeDefined()
  click('Show as a sequence')
  expect(useUi.getState().sequencing).toBe(true)
  click('Present this scenario')
  expect(useUi.getState().presenting).toMatchObject({ flowId: request.id, index: 0 })
})

it('shows a recovered variant and identifies steps in live, stored, and missing diagrams', () => {
  const live = diagram()
  keep(stored('inside', 'Order details', [node('ledger', 'database')]))
  useDiagram.setState({ model: {
    ...live,
    flows: [{
      ...request, base: 'deleted',
      steps: [
        step('live', { diagram: 'home', nodes: ['api'] }),
        step('stored', { diagram: 'inside', nodes: ['ledger'], out: true }),
        step('missing', { diagram: 'deleted', nodes: ['unknown'] }),
      ],
    }],
  } })
  const markup = draw()
  for (const phrase of ['plays only its own steps', 'Lights Orders (api)', 'in This diagram',
    'Lights ledger', 'in Order details', 'backs up', 'Lights unknown', 'in Diagram removed']) {
    expect(markup).toContain(phrase)
  }
})

it('allows marking a kept child, then removing the mark after that diagram is deleted', () => {
  useDiagram.setState({ model: diagram(step('enter', { nodes: ['api'] })) })
  const home = stored('home', 'Orders', [], { model: useDiagram.getState().model })
  keep(home, stored('inside', 'Order details', [], { parent: { diagramId: 'home', blockId: 'api' } }))
  draw()
  const before = control('button', 'Go into “Order details”')
  expect(before['aria-pressed']).toBe(false)
  before.onClick()
  draw()
  expect(control('button', 'Goes into “Order details”')['aria-pressed']).toBe(true)
  keep(home)
  draw()
  click('Goes into a diagram that was removed')
  expect(liveSteps()[0]?.into).toBeUndefined()
  expect(draw()).not.toContain('Goes into a diagram')
})

it('describes the return path and edits the chosen step and its simultaneous work', () => {
  useDiagram.setState({ model: diagram(answer) })
  draw()
  control('li', 'Back from Database').onClick()
  expect(useUi.getState().stepId).toBe(answer.id)
  const markup = draw()
  expect(markup).toContain('Back from Database to Orders (api) · Lights Orders (worker) · Down: Database')
  expect(markup).toContain('1 more at the same time')
  expect(control('button', 'Move this step earlier').disabled).toBe(true)
  expect(control('button', 'Move this step later').disabled).toBe(true)

  type('textarea', 'Caption of step 1', 'Send the receipt').onBlur()
  type('input', 'Who acts in this step', '   ').onBlur()
  expect(liveSteps()[0]).toMatchObject({ caption: 'Send the receipt' })
  expect(liveSteps()[0]?.actor).toBeUndefined()
  type('input', 'Who acts in this step', 'Order worker').onBlur()
  expect(liveSteps()[0]?.actor).toBe('Order worker')

  choose('Kind of step 1', 'message')
  expect(draw()).toContain('From Orders (api) to Database')
  choose('None. Only the blocks below are lit.', '')
  draw()
  expect(liveSteps()[0]?.edge).toBeUndefined()
  choose('None. Only the blocks below are lit.', 'request-link')
  expect(liveSteps()[0]?.edge).toBe('request-link')
  draw()
  click('Take Database out of "Blocks down"')
  draw()
  expect(liveSteps()[0]?.failedNodes).toBeUndefined()
  choose('Add a block to "Blocks down"', '')
  expect(liveSteps()[0]?.failedNodes).toBeUndefined()
  choose('Add a block to "Blocks down"', 'worker')
  expect(liveSteps()[0]?.failedNodes).toEqual(['worker'])

  draw()
  choose('Kind of the step played with step "untitled"', 'retry')
  type('input', 'Caption of the step played at the same time', 'Retry audit').onBlur()
  expect(liveSteps()[0]?.parallel).toMatchObject([{ type: 'retry', caption: 'Retry audit' }])
  draw()
  controls('button', 'Take this step away')[1]!.onClick()
  expect(liveSteps()[0]?.parallel).toBeUndefined()
})

it('lets a shared step start a branch while keeping the original step read-only', () => {
  const shared = step('shared', { caption: '' })
  useDiagram.setState({ model: { ...diagram(shared), flows: [
    { ...request, steps: [shared] },
    { id: 'variant', name: 'Worker unavailable', base: request.id, steps: [step('recover')] },
  ] } })
  useUi.setState({ flowId: 'variant', stepId: shared.id })
  const markup = draw()
  expect(markup).toContain('Shared')
  expect(markup).toContain('No caption yet')
  expect(controls('select', 'Kind of step 1')).toHaveLength(0)
  click('What if something goes wrong from here?')
  expect(liveFlows().map((flow) => flow.name)).toEqual([request.name, 'Worker unavailable', 'Worker unavailable: what if?'])
  expect(useUi.getState().flowId).toBe(liveFlows().at(-1)?.id)
  expect(liveSteps()).toEqual([shared])
})

it('edits the stored scenario while recording inside another diagram, then recovers if home is removed', () => {
  const home = diagram(step('first'), step('second', { diagram: 'inside', nodes: ['ledger'] }))
  const inside = { ...model([node('ledger', 'database')]), flows: [{ id: 'local', name: 'Local audit', steps: [] }] }
  useDiagrams.setState({ id: 'inside', name: 'Order details' })
  keep(stored('home', 'Orders', [], { model: home }), stored('inside', 'Order details', [], { model: inside }))
  useDiagram.setState({ model: inside })
  useUi.setState({
    flowId: 'local', recording: true, stepId: 'second',
    recordingContext: { homeId: 'home', homeName: 'Orders', flowId: request.id,
      stack: [{ diagramId: 'inside', diagramName: 'Order details', blockId: 'api' }] },
  })
  const contents = draw()
  expect(contents).toContain('Recording inside')
  expect(contents).toContain('Lights ledger')
  expect(controls('button', 'Present this scenario')).toHaveLength(0)
  type('input', 'Name of the scenario', 'Order investigation').onBlur()
  type('textarea', 'Caption of step 2', 'Inspect the ledger').onBlur()
  controls('button', 'Move this step earlier').find((button) => !button.disabled)!.onClick()
  const savedHome = () => loadSaved(storage).saved?.diagrams.find((item) => item.id === 'home')?.model.flows?.[0]
  expect(savedHome()).toMatchObject({
    name: 'Order investigation',
    steps: [{ id: 'second', caption: 'Inspect the ledger' }, { id: 'first' }],
  })
  draw()
  controls('button', 'Take this step away').at(-1)!.onClick()
  expect(savedHome()?.steps.map((own) => own.id)).toEqual(['second'])
  draw()
  click('What if something goes wrong from here?')
  expect(loadSaved(storage).saved?.diagrams.find((item) => item.id === 'home')?.model.flows?.[1])
    .toMatchObject({ base: request.id, branchAfter: 'second' })
  expect(liveFlows()).toEqual(inside.flows)

  keep(stored('inside', 'Order details', [], { model: inside }))
  hooks = hookSlots()
  const recovered = draw()
  expect(recovered).toContain('Scenario Local audit')
  expect(recovered).not.toContain('Recording inside')
})

it('opens system journeys from the scenario list', () => {
  useDiagram.setState({ model: diagram(step('Start')) })
  draw()
  click('All system journeys')
  expect(useUi.getState()).toMatchObject({ overview: true, overviewTab: 'journeys' })
})

it('backs out of a recorded child visit and marks the last child step as leaving', async () => {
  const home = stored('home', 'Orders', [], {
    systemId: 'orders', model: diagram(step('Read ledger', { diagram: 'inside', nodes: ['ledger'] })),
  })
  const inside = stored('inside', 'Order details', [node('ledger', 'database')], {
    systemId: 'orders', parent: { diagramId: 'home', blockId: 'api' },
  })
  saveSaved(savedWith([home, inside], {
    systems: { orders: systemRecord('orders', 'Orders', 'home') },
  }), storage)
  await useDiagrams.getState().open('home', { history: 'none' })
  useUi.setState({ flowId: request.id, recording: true })
  await useDiagrams.getState().openFrom('api', { keepRecording: true, history: 'none' })
  useUi.getState().setRecordingContext({
    homeId: 'home', homeName: 'Orders', flowId: request.id,
    stack: [{ diagramId: 'inside', diagramName: 'Order details', blockId: 'api' }],
  })

  draw()
  click('Back up')
  await vi.waitFor(() => {
    expect(useDiagrams.getState().id).toBe('home')
    expect(useUi.getState()).toMatchObject({ recording: true, recordingContext: null })
  })
  expect(liveSteps()[0]).toMatchObject({ diagram: 'inside', out: true })
  expect(draw()).toContain('backs up')
})

it('records into the visible scenario after undo removes a selected brief', () => {
  useDiagram.setState({ model: diagram(answer) })
  const { addBrief, undo } = useDiagram.getState()
  useUi.getState().setFlow(addBrief(undefined, true))
  undo()
  draw()
  click('Record: click blocks on the canvas, in order, to add steps')
  recordBlock('db')
  expect(liveSteps()).toHaveLength(2)
  expect(useUi.getState().recording).toBe(true)
})
