import { isValidElement, type ReactElement, type ReactNode } from 'react'
import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import { saveSaved } from '../io/storage.ts'
import { interactionOf } from '../model/connections.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from '../state/diagrams.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node, savedWith, stored, systemRecord } from '../testing/fixtures.ts'
import { hookSlots } from '../testing/hookSlots.ts'
import { BlockForm } from './BlockForm.tsx'
import { CustomBlocksSheet } from './CustomBlocksSheet.tsx'
import { DescribeSheet } from './DescribeSheet.tsx'
import { FoldingSection, PropertyField, TextAreaField, TextField } from './fields.tsx'

vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('react/jsx-dev-runtime', { spy: true })

let active: ReturnType<typeof hookSlots> | undefined
vi.mock('react', async (original) => {
  const react = await original<typeof import('react')>()
  return { ...react, useState: (initial: unknown) => active ? active.state(initial) : react.useState(initial) }
})

type Control = {
  id?: string
  htmlFor?: string
  children?: ReactNode
  label?: string
  name?: string
  placeholder?: string
  value?: string
  disabled?: boolean
  'aria-label'?: string
  'aria-checked'?: boolean | 'mixed'
  'aria-invalid'?: boolean
  onClick: (event: { currentTarget: unknown }) => void
  onChange: (event: { target: { value: string; files?: File[] } }) => void
  onBlur: () => void
  onKeyDown: (event: { key: string; ctrlKey?: boolean; metaKey?: boolean }) => void
}

// Re-render after dispatching the emitted control handlers, as in the map and link tests.
function page(view: () => ReactElement) {
  const hooks = hookSlots()
  const draw = () => {
    const render = () => {
      hooks.reset()
      vi.mocked(jsxDEV).mockClear()
      return renderToStaticMarkup(view())
    }
    active = hooks
    try {
      render()
      return render() // Apply controlled drafts that followed a changed saved value during render.
    } finally {
      active = undefined
    }
  }
  const controls = (tag: string) => vi.mocked(jsxDEV).mock.calls.flatMap(([type, props]) => type === tag ? [props as Control] : [])
  const control = (tag: string, name: string) => {
    const id = controls('label').find(({ children }) =>
      children === name || (isValidElement<Control>(children) && children.props.children === name))?.htmlFor
    const found = controls(tag).find((props) =>
      props.id === (id ?? name) || props['aria-label'] === name || props.name === name || props.placeholder === name ||
      props.children === name || (Array.isArray(props.children) && props.children.includes(name)))
    if (!found) throw new Error(`Missing ${tag} “${name}”`)
    return found
  }
  const input = (label: string) => {
    for (const { children } of controls('label')) {
      if (!Array.isArray(children)) continue
      const elements = children.filter((child): child is ReactElement<Control> => isValidElement(child))
      if (elements.some(({ props }) => props.label === label)) {
        const found = elements.find(({ type }) => type === 'input' || type === 'textarea')
        if (found) return found.props
      }
    }
    throw new Error(`Missing field “${label}”`)
  }
  const click = (name: string, currentTarget: unknown = { closest: () => null }) => {
    const button = control('button', name)
    expect(button.disabled).not.toBe(true)
    button.onClick({ currentTarget })
    return draw()
  }
  const change = (field: Control, value: string) => {
    field.onChange({ target: { value } })
    return draw()
  }
  const enter = (label: string, value: string) => {
    change(input(label), value)
    input(label).onKeyDown({ key: 'Enter' })
    return draw()
  }
  draw()
  return { draw, control, input, click, change, enter }
}

function storage() {
  const entries = new Map<string, string>()
  return {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => void entries.set(key, value),
    removeItem: (key: string) => void entries.delete(key),
  }
}

beforeEach(() => {
  useDiagramStorage(storage())
  useDiagram.setState(createInitialState(), true)
  useDiagram.setState({ model: model() })
  useDiagrams.setState(createDiagramsState(), true)
  useDiagrams.setState({ id: 'current' })
  useUi.setState({ describing: true, customBlocks: true, deleting: null, reviewField: undefined, toasts: [] })
})

it('commits text once, discards Escape edits, and follows a replaced value', () => {
  let saved = 'Before'
  const save = vi.fn((next: string) => { saved = next })
  const view = page(() => <TextField label="Name" value={saved} onChange={save} />)
  view.input('Name').onBlur()
  expect(save).not.toHaveBeenCalled()
  view.enter('Name', 'After')
  view.input('Name').onBlur()
  expect(save.mock.calls).toEqual([['After']])
  view.change(view.input('Name'), 'Discard me')
  view.input('Name').onKeyDown({ key: 'Escape' })
  view.draw()
  expect(view.input('Name').value).toBe('After')
  view.change(view.input('Name'), 'Unsaved')
  saved = 'Restored'
  view.draw()
  expect(view.input('Name').value).toBe('Restored')
  view.change(view.input('Name'), 'Blur commits')
  view.input('Name').onBlur()
  expect(saved).toBe('Blur commits')
})

it('allows line breaks in notes and saves on modified Enter or blur', () => {
  let saved = 'Original'
  const save = vi.fn((next: string) => { saved = next })
  const view = page(() => <TextAreaField label="Notes" value={saved} hint="For reviewers" onChange={save} />)
  view.input('Notes').onBlur()
  view.change(view.input('Notes'), 'Two\nlines')
  view.input('Notes').onKeyDown({ key: 'Enter' })
  expect(save).not.toHaveBeenCalled()
  view.input('Notes').onKeyDown({ key: 'Enter', ctrlKey: true })
  view.draw()
  expect(saved).toBe('Two\nlines')
  view.change(view.input('Notes'), 'Discarded')
  view.input('Notes').onKeyDown({ key: 'Escape' })
  view.draw()
  expect(view.input('Notes').value).toBe('Two\nlines')
  view.change(view.input('Notes'), 'Saved on blur')
  view.input('Notes').onBlur()
  expect(saved).toBe('Saved on blur')
  view.draw()
  view.change(view.input('Notes'), '')
  view.input('Notes').onKeyDown({ key: 'Enter', metaKey: true })
  expect(saved).toBe('')
})

it('rejects an invalid numeric draft, accepts the correction, and clears the optional value', () => {
  let saved: number | null = 25
  const save = vi.fn((next) => { saved = next })
  const view = page(() => <PropertyField field={{ key: 'rate', label: 'Rate', type: 'number', min: 1, nullable: true }} value={saved} onChange={save} />)
  const rate = () => view.control('input', 'Rate')
  rate().onBlur()
  expect(save).not.toHaveBeenCalled()
  view.change(rate(), '0')
  expect(rate()['aria-invalid']).toBe(false)
  rate().onKeyDown({ key: 'Enter' })
  expect(view.draw()).toContain('Use 1 or more.')
  expect(rate()['aria-invalid']).toBe(true)
  expect(save).not.toHaveBeenCalled()
  view.change(rate(), ' 42 ')
  expect(rate()['aria-invalid']).toBe(false)
  rate().onBlur()
  view.draw()
  expect(saved).toBe(42)
  view.change(rate(), '27')
  rate().onKeyDown({ key: 'Escape' })
  view.draw()
  expect(rate().value).toBe('42')
  view.change(rate(), '   ')
  rate().onBlur()
  expect(view.draw()).toContain('placeholder="Not set"')
  expect(saved).toBeNull()
  saved = 17
  view.draw()
  view.click('Clear')
  expect(saved).toBeNull()
})

it('resolves mixed choices and only toggles the selected multienum item', () => {
  const options = [{ value: 'read', label: 'Read' }, { value: 'write', label: 'Write' }, { value: 'both', label: 'Both' }]
  const save = vi.fn()
  const mixed = page(() => <PropertyField field={{ key: 'mode', label: 'Mode', type: 'enum', options }} value="read" state={{ mixed: true }} onChange={save} />)
  expect(mixed.control('select', 'Mode').value).toBe('')
  expect(mixed.control('option', 'Mixed').disabled).toBe(true)
  mixed.change(mixed.control('select', 'Mode'), 'write')
  expect(save).toHaveBeenLastCalledWith('write')

  const list = page(() => <PropertyField field={{ key: 'permissions', label: 'Permissions', type: 'multienum', options }} value={['read', false]} onChange={save} />)
  expect(list.control('button', 'Read')['aria-checked']).toBe(true)
  list.click('Write')
  expect(save).toHaveBeenLastCalledWith(['read', 'write'])
  list.click('Read')
  expect(save).toHaveBeenLastCalledWith([])
})

it('opens and closes a counted section with its contents', () => {
  const section = page(() => <FoldingSection title="Review notes" count={2}>Check the backup</FoldingSection>)
  expect(section.draw()).not.toContain('Check the backup')
  expect(section.click('Review notes')).toContain('Check the backup')
  expect(section.click('Review notes')).not.toContain('Check the backup')
})

it('resets an inspector override and removes cleared values and obsolete layers from the drawing', () => {
  useDiagram.setState({ model: {
    ...model([{ ...node('db', 'database', { replicas: 3, dataSizeGb: 50 }), layer: 'legacy' }]),
    layers: [{ id: 'data', name: 'Data', order: 0, orientation: 'row' }],
  } })
  const block = page(() => <BlockForm id="db" />)
  const db = () => useDiagram.getState().model.nodes[0]
  expect(block.draw()).toContain('legacy (not a layer in this diagram)')
  expect(block.control('input', 'Replicas').value).toBe('3')
  // Each button says the field it acts on, and no more than that: not the field's description too.
  expect(block.control('button', 'Reset Replicas')['aria-label']).toBe('Reset Replicas')
  expect(block.control('button', 'Clear Data size (GB)')['aria-label']).toBe('Clear Data size (GB)')
  block.click('Reset')
  expect(block.control('input', 'Replicas').value).toBe('1')
  block.click('Clear')
  expect(db()?.props).toEqual({})
  const layer = () => block.control('select', 'block-layer')
  block.change(layer(), 'data')
  expect(db()?.layer).toBe('data')
  block.change(layer(), '')
  expect(db()?.layer).toBeUndefined()
  block.click('Lock this block in place')
  expect(db()?.locked).toBe(true)
  block.click('Unlock this block')
  expect(db()?.locked).not.toBe(true)
})

it.each(['Reset Replicas', 'Clear Data size (GB)'])('gives the focus to the field once “%s” has changed its value', (name) => {
  useDiagram.setState({ model: model([node('db', 'database', { replicas: 3, dataSizeGb: 50 })]) })
  const block = page(() => <BlockForm id="db" />)
  const before = useDiagram.getState().model
  const changedAtFocus: boolean[] = []
  const input = { focus: () => changedAtFocus.push(useDiagram.getState().model !== before) }
  const field = { querySelector: (selector: string) => (selector.includes('input') ? input : null) }
  block.click(name, { closest: (selector: string) => (selector === '.field' ? field : null) })
  expect(changedAtFocus).toEqual([true])
})

it('confirms inferred inspector evidence and ungroups without losing the contents', () => {
  useDiagram.setState({ model: model([
    { ...node('boundary', 'group', { kind: 'team' }), evidence: { type: { origin: 'inferred' }, '': { origin: 'inferred' } } },
    { ...node('api', 'service'), parent: 'boundary' },
  ]) })
  const group = page(() => <BlockForm id="boundary" />)
  expect(group.draw()).toContain('One block sits inside.')
  group.click('Confirm the block type')
  expect(group.click('Confirm the block itself')).toContain('Confirmed by')
  expect(group.click('Take the group away, keep the blocks')).toBe('')
  expect(useDiagram.getState().model.nodes).toMatchObject([{ id: 'api', type: 'service' }])
  expect(useDiagram.getState().model.nodes[0]?.parent).toBeUndefined()
})

it('asks before removing an inside diagram and counts its descendants', () => {
  const kept = storage()
  const root = stored('root', 'Orders', [node('api', 'service')], { systemId: 'orders' })
  const inside = stored('inside', 'Service details', [node('db', 'database')], { systemId: 'orders', parent: { diagramId: 'root', blockId: 'api' } })
  const leaf = stored('leaf', 'Database details', [], { systemId: 'orders', parent: { diagramId: 'inside', blockId: 'db' } })
  saveSaved(savedWith([root, inside, leaf], { systems: { orders: systemRecord('orders', 'Orders', 'root') } }), kept)
  useDiagramStorage(kept)
  useDiagrams.setState({ id: root.id, name: root.name, listing: [root, inside, leaf] })
  useDiagram.setState({ model: root.model })
  const block = page(() => <BlockForm id="api" />)
  expect(block.draw()).toContain('Service details')
  expect(block.click('Actions for the inside diagram')).toContain('Remove inside diagram')
  expect(block.click('Remove inside diagram')).not.toContain('Remove inside diagram')
  expect(useUi.getState().deleting).toMatchObject({ diagramId: 'inside', diagrams: 2 })
  expect(block.draw()).toContain('Service details')
})

it('draws the confirmed outline, including an explicit unspecified connection', async () => {
  const view = page(() => <DescribeSheet />)
  view.change(view.control('input', 'describe-name'), 'Order intake')
  view.change(view.control('textarea', 'outline'), 'Orders API\n  Order events')
  expect(view.click('Draw it')).toContain('Proposed connections')
  expect(useDiagram.getState().model.nodes).toEqual([])
  view.change(view.control('select', 'Kind of Order events'), 'queue')
  view.change(view.control('select', 'Interaction from Orders API to Order events'), 'unspecified')
  expect(view.click('Draw it')).toContain('Drawing…')
  await vi.waitFor(() => expect(view.draw()).toBe(''))
  const drawing = useDiagram.getState().model
  expect(useDiagrams.getState().name).toBe('Order intake')
  expect(drawing.nodes).toContainEqual(expect.objectContaining({ name: 'Order events', type: 'queue' }))
  expect(drawing.edges.map(interactionOf)).toEqual(['unspecified'])
})

it('keeps a confirmed outline open on storage refusal and draws it on retry', async () => {
  const kept = storage()
  useDiagramStorage(kept)
  await useDiagrams.getState().importModel(model([node('original', 'service')]), 'Existing')
  useDiagramStorage({ ...kept, setItem: () => { throw new Error('Storage is full') } })
  const view = page(() => <DescribeSheet />)
  view.change(view.control('textarea', 'outline'), 'Client app')
  expect(view.click('Draw it')).toContain('Kind of Client app')
  expect(view.click('Draw it')).toContain('Drawing…')
  await vi.waitFor(() => {
    expect(view.draw()).toContain('Kind of Client app')
    expect(view.control('button', 'Draw it').disabled).toBe(false)
  })
  expect(useDiagrams.getState().name).toBe('Existing')
  expect(useDiagram.getState().model.nodes.map(({ id }) => id)).toEqual(['original'])
  useDiagramStorage(kept)
  view.click('Draw it')
  await vi.waitFor(() => expect(view.draw()).toBe(''))
  expect(useDiagram.getState().model.nodes.map(({ name }) => name)).toEqual(['Client app'])
})

it('recovers from rejected Mermaid text and rechecks the revised preview', async () => {
  const view = page(() => <DescribeSheet />)
  view.click('Paste Mermaid')
  view.change(view.control('textarea', 'mermaid'), ' ')
  expect(view.control('button', 'Draw it').disabled).toBe(true)
  view.change(view.control('textarea', 'mermaid'), 'not a flowchart')
  view.click('Draw it')
  await vi.waitFor(() => expect(view.draw()).toContain('role="status"'))
  expect(view.control('button', 'Draw it').disabled).toBe(false)
  expect(view.change(view.control('textarea', 'mermaid'), 'flowchart LR\n A[API] --> B[Store]')).not.toContain('role="status"')
  expect(view.click('Draw it')).toContain('Kind of Store')
  view.change(view.control('select', 'Kind of Store'), 'queue')
  expect(view.change(view.control('textarea', 'mermaid'), 'flowchart LR\n A[API] --> B[Orders DB]')).not.toContain('Kind of Store')
  expect(view.click('Draw it')).toContain('Kind of Orders DB')
  expect(view.control('select', 'Kind of Orders DB').value).toBe('database')
  view.click('Close')
  expect(view.draw()).toBe('')
})

it('reads a local deployment file and derives the default name after selection', async () => {
  const view = page(() => <DescribeSheet />)
  view.click('From deployed file')
  view.control('input', 'describe-deployed-file').onChange({ target: { value: '' } })
  expect(view.control('button', 'Draw it').disabled).toBe(true)
  const file = new File(['services:\n  api:\n    image: nginx\n'], 'compose.yml')
  view.control('input', 'describe-deployed-file').onChange({ target: { value: file.name, files: [file] } })
  await vi.waitFor(() => expect(view.draw()).toContain('Chosen: compose.yml'))
  expect(view.control('input', 'describe-name').value).toBe('compose')
  view.click('Draw it')
  await vi.waitFor(() => expect(view.draw()).toBe(''))
  expect(useDiagrams.getState().name).toBe('compose')
  expect(useDiagram.getState().model.nodes).toContainEqual(expect.objectContaining({ name: 'api' }))
})

const cache = { type: 'sessionStore', label: 'Session store', extends: 'cache', colour: '#0E9F8A', category: 'Data' }

it('keeps a rejected custom block draft and saves the corrected type and its properties', () => {
  useDiagram.setState({ model: { ...model(), blocks: [cache] } })
  const view = page(() => <CustomBlocksSheet />)
  view.click('New block')
  expect(view.control('button', 'Define the block').disabled).toBe(true)
  view.enter('Name', 'Session store')
  view.change(view.control('select', 'kind'), 'database')
  view.change(view.control('select', 'icon'), 'database')
  view.change(view.control('select', 'colour'), '#0E9F8A')
  view.enter('Category', 'Payments')
  view.click('Add a property')
  view.enter('Property 1', 'Encrypted')
  view.click('Add a property')
  view.enter('Property 2', 'Audited')
  expect(view.click('Keep these words')).toContain('already defined')
  expect(useDiagram.getState().model.blocks).toEqual([cache])
  expect(view.input('Property 2').value).toBe('Audited')
  view.enter('Name', 'Payment ledger')
  view.change(view.control('select', 'icon'), '')
  view.click('Take it away')
  expect(view.input('Property 1').value).toBe('Audited')
  expect(view.click('Define the block')).not.toContain('already defined')
  expect(useDiagram.getState().model.blocks).toEqual([cache, expect.objectContaining({
    type: 'paymentLedger', extends: 'database', category: 'Payments', colour: '#0E9F8A', icon: undefined,
    props: [{ key: 'audited', label: 'Audited', type: 'boolean' }],
  })])
})

it.each([
  ['Leave them as plain blocks', [{ id: 'sessions', type: 'cache' }, { id: 'api', type: 'service' }], 1],
  ['Take them away with it', [{ id: 'api', type: 'service' }], 0],
] as const)('lets the person cancel removal, then choose “%s”', (action, nodes, connections) => {
  useDiagram.setState({ model: {
    ...model([node('sessions', cache.type), node('api', 'service')], [edge('api', 'sessions')]),
    blocks: [cache, { ...cache, type: 'unused', label: 'Unused' }],
  } })
  const view = page(() => <CustomBlocksSheet />)
  view.click('Change Session store')
  expect(view.input('Name').value).toBe('Session store')
  view.click('Leave it')
  expect(view.click('Take Unused away')).not.toContain('Keep the type')
  expect(view.click('Take Session store away')).toContain('1 blocks on the canvas')
  view.click('Keep the type')
  expect(useDiagram.getState().model.blocks).toEqual([cache])
  view.click('Take Session store away')
  view.click(action)
  const drawing = useDiagram.getState().model
  expect(drawing.blocks).toBeUndefined()
  expect(drawing.nodes.map(({ id, type }) => ({ id, type }))).toEqual(nodes)
  expect(drawing.edges).toHaveLength(connections)
})
