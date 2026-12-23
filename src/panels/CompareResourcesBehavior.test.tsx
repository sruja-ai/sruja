import { Children, isValidElement } from 'react'
import type { ReactNode } from 'react'
import { jsx, jsxs } from 'react/jsx-runtime'
import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RESOURCE_INVENTORY_FORMAT } from '../io/resources/resourceInventory.ts'
import { RESOURCE_MAPPING_FORMAT } from '../io/resources/resourceMapping.ts'
import type { Model } from '../model/types.ts'
import { useDiagrams, useDiagramStorage } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useResourceMatchConflicts } from '../state/resourceMatchConflicts.ts'
import { useUi } from '../state/ui.ts'
import { hookSlots } from '../testing/hookSlots.ts'
import { model, node } from '../testing/fixtures.ts'
import { CompareResources } from './CompareResources.tsx'
import { parseBrowserInventory, readBrowserResourceFile } from './compareResourcesFiles.ts'

vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))
vi.mock('react/jsx-dev-runtime', { spy: true })
vi.mock('react/jsx-runtime', { spy: true })
let hooks: ReturnType<typeof hookSlots> | undefined
vi.mock('react', async (original) => {
  const react = await original<typeof import('react')>()
  return {
    ...react,
    useState: (initial: unknown) => hooks ? hooks.state(initial) : react.useState(initial),
    useRef: (initial: unknown) => hooks ? hooks.slot(() => ({ current: initial })) : react.useRef(initial),
  }
})

type Control = {
  id?: string
  children?: ReactNode
  disabled?: boolean
  'aria-label'?: string
  onClick?: (event: { currentTarget: null }) => void
  onChange?: (event: { target: { value: string; files?: File[] } }) => void
}

const secret = 'sensitive-value-for-this-test'
const mapping = {
  schemaVersion: RESOURCE_MAPPING_FORMAT, id: 'acme', name: 'Acme registry', version: '1',
  resources: [{ resource: 'acme/db', block: 'database', fields: [
    { from: 'copies', to: 'replicas' }, { from: 'protected', to: 'backups' },
  ] }],
}
const observation = { source: 'registry', environment: 'production', observedAt: '2000-01-02T00:00:00Z', revision: 'rev-2' }
const inventory = (resources: unknown[], extra = {}) => ({ schemaVersion: RESOURCE_INVENTORY_FORMAT, ...observation, resources, ...extra })
const resource = (id: string, name: string, attributes = {}, sensitive: string[] = []) => ({ id, name, type: 'acme/db', attributes, sensitive })
const block = (id: string, name: string) => ({ ...node(id, 'database'), name })
const confirmation = { ...observation, resourceId: 'observed', block: 'orders', name: 'Previous name' }

function words(children: ReactNode): string {
  return Children.toArray(children).map((child) => isValidElement<Control>(child) ? words(child.props.children) : String(child)).join('')
}

function openPanel(mine: Model) {
  const slots = hookSlots()
  useDiagram.getState().openReady(mine)
  useDiagrams.setState({ id: 'original' })
  useUi.setState({ comparing: true, compareMode: 'resources', viewOnly: false })
  function draw() {
    vi.clearAllMocks()
    slots.reset()
    hooks = slots
    try {
      const { model, packs } = useDiagram.getState()
      return renderToStaticMarkup(<CompareResources mine={model} packs={packs} diagramId={useDiagrams.getState().id} />)
    } finally {
      hooks = undefined
    }
  }
  function controls(tag: string): Control[] {
    const calls = [...vi.mocked(jsx).mock.calls, ...vi.mocked(jsxs).mock.calls, ...vi.mocked(jsxDEV).mock.calls]
    return calls.flatMap(([type, props]) => type === tag ? [props as Control] : [])
  }
  function button(label: string): Control {
    const found = controls('button').find((button) => (button['aria-label'] ?? words(button.children)) === label)
    if (!found?.onClick) throw new Error(`Missing button ${label}`)
    return found
  }
  function click(label: string) {
    button(label).onClick!({ currentTarget: null })
    return draw()
  }
  function select(kind: string, value: string) {
    const found = controls('select').find((select) => words(select.children).includes(kind))
    if (!found?.onChange) throw new Error(`Missing select ${kind}`)
    found.onChange({ target: { value } })
    return draw()
  }
  function choose(kind: 'mapping' | 'inventory', file: File) {
    const input = controls('input').find((input) => input.id === `compare-resources-${kind}`)
    if (!input?.onChange) throw new Error(`Missing ${kind} input`)
    const target = { value: file.name, files: [file] }
    input.onChange({ target })
    expect(target.value).toBe('')
  }
  async function importFiles(data: unknown, expected = 'Comparison ready.', nextMapping = mapping) {
    draw()
    choose('mapping', new File([JSON.stringify(nextMapping)], 'mapping.json'))
    choose('inventory', new File([JSON.stringify(data)], 'inventory.json'))
    return vi.waitFor(() => {
      const markup = draw()
      expect(markup).toContain(expected)
      return markup
    }, { interval: 5 })
  }
  return { draw, button, click, select, choose, importFiles }
}

afterEach(() => {
  useDiagram.setState(useDiagram.getInitialState(), true)
  useDiagrams.setState(useDiagrams.getInitialState(), true)
  useUi.setState(useUi.getInitialState(), true)
  useResourceMatchConflicts.setState(useResourceMatchConflicts.getInitialState(), true)
})

describe('the browser inventory comparison', () => {
  it('confirms only proposed rows in one step, lets a person forget one, and keeps repeated imports read-only', async () => {
    const mine = model([block('orders', 'Orders'), block('billing', 'Billing'), block('east', 'Cache'), block('west', 'Cache'), block('other', 'Other')])
    const panel = openPanel(mine)
    const snapshot = inventory([resource('o', 'Orders'), resource('b', 'Billing'), resource('cache', 'Cache')])
    const markup = await panel.importFiles(snapshot)
    expect(markup).toContain('Ambiguous (1)')
    expect(markup).toContain('Unknown from partial inventory (1)')
    expect(markup).toContain('This inventory is more than 30 days old.')
    expect(markup).not.toContain('deleted')
    expect(useDiagram.getState().model).toBe(mine)
    panel.click('Confirm all proposed (2)')
    const confirmed = useDiagram.getState().model
    expect(confirmed.resourceMatches?.map(({ resourceId }) => resourceId)).toEqual(['b', 'o'])
    expect(confirmed.nodes).toBe(mine.nodes)
    expect(useDiagram.getState().history.past).toEqual([mine])
    useDiagram.getState().undo()
    expect(useDiagram.getState().model).toEqual(mine)

    panel.draw()
    panel.click('Confirm match')
    expect(useDiagram.getState().model.resourceMatches).toHaveLength(1)
    const renewed = await panel.importFiles(snapshot)
    expect(renewed).toContain('Matched (1)')
    expect(useDiagram.getState().history.past).toHaveLength(1)
    panel.select('Matched (1)', 'matched')
    panel.click('Forget match')
    expect(useDiagram.getState().model).toEqual(mine)
    useDiagram.getState().undo()
    expect(useDiagram.getState().model.resourceMatches).toHaveLength(1)
  })

  it('keeps conflicting confirmations from an opened file out of bulk confirmation until they are forgotten', async () => {
    const kept = new Map<string, string>()
    useDiagramStorage({ getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => void kept.set(key, value), removeItem: (key) => void kept.delete(key) })
    const orders = model([block('orders', 'Orders'), block('billing', 'Billing')])
    const duplicate = { ...confirmation, resourceId: 'o' }
    const file = { ...orders, resourceMatches: [duplicate, duplicate] }
    const wasOpened = await useDiagrams.getState().importFile(new File([JSON.stringify(file)], 'duplicates.json'))
    expect(wasOpened, JSON.stringify(useUi.getState().toasts)).toBe(true)
    const id = useDiagrams.getState().id
    const panel = openPanel(useDiagram.getState().model)
    useDiagrams.setState({ id })
    const markup = await panel.importFiles(inventory([resource('o', 'Orders'), resource('b', 'Billing')]))
    expect(markup).toContain('Confirm all proposed (1)')
    panel.click('Confirm all proposed (1)')
    expect(useDiagram.getState().model.resourceMatches?.map(({ resourceId }) => resourceId)).toEqual(['b'])

    expect(panel.draw()).toContain('Comparison notes (1)')
    panel.select('Comparison notes (1)', 'notes')
    expect(panel.click('Forget conflicting matches')).toContain('Conflicting matches forgotten.')
    expect(panel.draw()).toContain('Proposed (1)')
    panel.select('Proposed (1)', 'proposed')
    panel.click('Confirm match')
    expect(useDiagram.getState().model.resourceMatches?.map(({ resourceId }) => resourceId)).toEqual(['b', 'o'])
  })

  it('requires a candidate choice even when the resource name matches both blocks', async () => {
    const mine = model([block('east', 'Cache'), block('west', 'Cache')])
    const panel = openPanel(mine)
    await panel.importFiles(inventory([resource('cache', 'Cache')]))
    expect(panel.button('Confirm chosen match').disabled).toBe(true)
    panel.select('Cache (west)', 'west')
    expect(panel.button('Confirm chosen match').disabled).toBe(false)
    panel.click('Confirm chosen match')
    expect(useDiagram.getState().model.resourceMatches).toEqual([{ ...observation, resourceId: 'cache', name: 'Cache', block: 'west' }])
    expect(useDiagram.getState().model.nodes).toBe(mine.nodes)
  })

  it('applies one property, keeps sensitive values out, and makes the property edit undoable', async () => {
    const mine = { ...model([block('orders', 'Renamed block')]), resourceMatches: [confirmation] }
    const panel = openPanel(mine)
    const snapshot = inventory([resource('observed', 'Renamed resource', { copies: 4, protected: secret, unmapped: secret }, ['protected', 'unmapped'])])
    const result = await panel.importFiles(snapshot)
    expect(result).toContain('Resource renamed from Previous name')
    const properties = panel.click('Properties (1)')
    expect(properties).toContain('Inventory <code>4</code>')
    expect(properties).not.toContain(secret)
    panel.click('Use inventory value for replicas')
    const edited = useDiagram.getState().model
    expect(edited.nodes).toEqual([{ ...mine.nodes[0], props: { replicas: 4 } }])
    expect(edited.resourceMatches).toBe(mine.resourceMatches)
    expect(useDiagram.getState().history.past).toEqual([mine])
    expect(JSON.stringify({ edited, toasts: useUi.getState().toasts, history: useDiagram.getState().history })).not.toContain(secret)
    const notes = panel.select('Comparison notes (2)', 'notes')
    expect(notes).toContain('marks attribute &quot;protected&quot; as sensitive')
    expect(notes).toContain('marks attribute &quot;unmapped&quot; as sensitive')
    expect(notes).not.toContain(secret)
    useDiagram.getState().undo()
    expect(useDiagram.getState().model).toEqual(mine)
    expect(await panel.importFiles(inventory(snapshot.resources, { observedAt: '1999-12-30T00:00:00Z' })))
      .toContain('older than a confirmed observation at 2000-01-02T00:00:00Z')
  })

  it('discards stale actions after an undo, a diagram switch, view-only, or a new file selection', async () => {
    const mine = model([block('orders', 'Orders')])
    const panel = openPanel(mine)
    const snapshot = inventory([resource('o', 'Orders')])
    await panel.importFiles(snapshot)
    const confirm = panel.button('Confirm match').onClick!
    useUi.setState({ viewOnly: true })
    confirm({ currentTarget: null })
    expect(panel.draw()).toContain('This diagram is view-only.')
    expect(useDiagram.getState().model).toBe(mine)
    useUi.setState({ viewOnly: false })

    useDiagram.getState().updateBlock('orders', { notes: 'Edited during comparison' })
    panel.draw()
    const staleAfterUndo = panel.button('Confirm match').onClick!
    useDiagram.getState().undo()
    staleAfterUndo({ currentTarget: null })
    expect(useDiagram.getState().model).toEqual(mine)

    panel.draw()
    const staleAfterSwitch = panel.button('Confirm match').onClick!
    useDiagrams.setState({ id: 'other' })
    staleAfterSwitch({ currentTarget: null })
    expect(useDiagram.getState().model).toEqual(mine)

    panel.draw()
    const staleAfterFile = panel.button('Confirm match').onClick!
    const oversized = new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'too-large.json')
    panel.choose('inventory', oversized)
    staleAfterFile({ currentTarget: null })
    expect(useDiagram.getState().model).toEqual(mine)
    expect(await readBrowserResourceFile(oversized, parseBrowserInventory)).toEqual({ ok: false, errors: ['A file can be up to 5 MiB.'] })
    expect(panel.draw()).not.toContain('Confirm match')
  })

  it('paginates a large result and a large candidate list', async () => {
    const candidates = Array.from({ length: 26 }, (_, index) => block(`block-${String(index).padStart(2, '0')}`, 'Common name'))
    const panel = openPanel(model(candidates))
    const many = Array.from({ length: 1000 }, (_, index) => resource(`extra-${String(index).padStart(4, '0')}`, `Extra ${index}`))
    const report = await panel.importFiles(inventory([...many, resource('common', 'Common name')], { complete: true }))
    expect(report).toContain('Not in diagram (1000)')
    expect(report).toContain('block-19')
    expect(report).not.toContain('block-20')
    expect(panel.click('Next')).toContain('block-25')
    const list = panel.select('Not in diagram (1000)', 'notInDiagram')
    expect(list).toContain('extra-0007')
    expect(list).not.toContain('extra-0008')
    expect(panel.click('Next')).toContain('extra-0008')
    expect(list).toContain('Complete inventory')
  })
})
