import { Children, isValidElement } from 'react'
import type { ReactNode, RefObject } from 'react'
import { hookSlots } from '../testing/hookSlots.ts'
import { jsxDEV } from 'react/jsx-dev-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MAX_RESOURCE_FILE_BYTES } from '../io/resources/resourceFile.ts'
import { DEPLOYED_SOURCE } from '../model/evidence.ts'
import type { Model } from '../model/types.ts'
import { saveSaved } from '../io/storage.ts'
import { useDiagrams, useDiagramStorage } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node, savedWith, stored, systemRecord } from '../testing/fixtures.ts'
import { CompareDeployed } from './CompareDeployed.tsx'

// Capture controls as in mapInteractions.test.tsx. Carry the panel's state between server
// renders so its event handlers can be exercised in the same DOM-free harness.
vi.mock('react/jsx-dev-runtime', { spy: true })
let active: ReturnType<typeof hookSlots> | undefined
vi.mock('react', async (original) => {
  const react = await original<typeof import('react')>()
  return { ...react, useState: (initial: unknown) => active ? active.state(initial) : react.useState(initial) }
})

afterEach(() => {
  vi.clearAllMocks()
  useDiagram.setState(useDiagram.getInitialState(), true)
  useDiagrams.setState(useDiagrams.getInitialState(), true)
  useUi.setState({ deleting: null })
})

type Control = {
  id?: string
  className?: string
  children?: ReactNode
  value?: string
  onClick?: () => void
  onChange?: (event: { target: { value: string; files?: File[]; checked?: boolean } }) => void
  ref?: RefObject<{ click: () => void } | null>
}

function words(children: ReactNode): string {
  return Children.toArray(children).map((child) =>
    isValidElement<Control>(child) ? words(child.props.children) : String(child),
  ).join('')
}

function openPanel(mine: Model) {
  const state = hookSlots()
  useDiagram.getState().openReady(mine)

  function Panel() {
    state.reset()
    active = state
    try {
      const { model, packs } = useDiagram.getState()
      return CompareDeployed({ mine: model, packs })
    } finally {
      active = undefined
    }
  }

  function draw() {
    vi.mocked(jsxDEV).mockClear()
    return renderToStaticMarkup(<Panel />)
  }

  function controls(tag: string): Control[] {
    return vi.mocked(jsxDEV).mock.calls.flatMap(([type, props]) => type === tag ? [props as Control] : [])
  }

  function input(id: string) {
    const found = controls('input').find((props) => props.id === id)
    if (!found?.onChange) throw new Error(`Missing input ${id}`)
    return { change: found.onChange, ref: found.ref }
  }

  /** What an input holds as the page is drawn now, without working it. */
  function value(id: string) {
    const found = controls('input').find((props) => props.id === id)
    if (!found) throw new Error(`Missing input ${id}`)
    return found.value ?? ''
  }

  function rowButtons(row: string) {
    const found = controls('li').find((props) =>
      props.className === 'compare__diff-row' && words(props.children).startsWith(row),
    )
    if (!found) throw new Error(`Missing difference ${row}`)
    return Children.toArray(found.children).flatMap((child) =>
      isValidElement<Control>(child) && child.type === 'button' ? [child.props] : [],
    )
  }

  function click(label: string, row?: string) {
    const buttons = row === undefined ? controls('button') : rowButtons(row)
    const action = buttons.find((props) => words(props.children) === label)?.onClick
    if (!action) throw new Error(`Missing action ${label}${row ? ` in ${row}` : ''}`)
    action()
  }

  function selectFile(name: string, text: string, outcome: string) {
    const target = { value: name, files: [new File([text], name)] }
    input('compare-deployed-file').change({ target })
    expect(target.value).toBe('')
    return vi.waitFor(() => expect(draw()).toContain(outcome), { interval: 5 })
  }

  function environment(value: string) {
    input('compare-deployed-scope').change({ target: { value } })
    return draw()
  }

  async function afterEdit(count: number) {
    await vi.waitFor(() => expect(useDiagram.getState().history.past).toHaveLength(count), { interval: 5 })
    draw()
    return useDiagram.getState().model
  }

  return { draw, input, value, click, rowButtons, selectFile, environment, afterEdit }
}

const apiOnly = 'services:\n  api: {}'
const changedCompose = `
services:
  api:
    depends_on: [cache, worker]
  cache:
    image: redis:7
  db:
    image: postgres:17
  worker: {}
`
const beforeChanges = () => model([
  node('api', 'service'),
  node('cache', 'cache'),
  node('db', 'database'),
  node('legacy', 'database'),
], [edge('cache', 'db')])

describe('comparing a deployed snapshot', () => {
  it('says so when the part of the app that reads the file cannot be fetched, and reads it once it can', async () => {
    const panel = openPanel(model([node('api', 'service')]))
    panel.draw()
    vi.doMock('../io/deployed/readDeployed.ts', () => { throw new Error('offline') })
    await panel.selectFile('compose.yaml', changedCompose, 'could not be loaded. Check the connection')
    vi.doUnmock('../io/deployed/readDeployed.ts')
    await panel.selectFile('compose.yaml', changedCompose, 'worker')
  })

  it('refuses a deployed file over 5 MiB before calling text() and stays usable for a smaller file', async () => {
    const mine = model([node('api', 'service')])
    const panel = openPanel(mine)
    panel.draw()

    const huge = new File([new Uint8Array(MAX_RESOURCE_FILE_BYTES + 1)], 'huge-compose.yml')
    const read = vi.spyOn(huge, 'text')
    const target = { value: huge.name, files: [huge] }
    panel.input('compare-deployed-file').change({ target })
    expect(target.value).toBe('')

    await vi.waitFor(() => {
      const html = panel.draw()
      expect(html).toContain('role="status"')
      expect(html).toContain('&quot;huge-compose.yml&quot; is larger than 5 MiB.')
      expect(html).toContain('Open a smaller file.')
    }, { interval: 5 })
    expect(read).not.toHaveBeenCalled()
    expect(useDiagram.getState().model).toBe(mine)

    await panel.selectFile('clean-compose.yml', apiOnly, 'This diagram matches everything clean-compose.yml says.')
    expect(panel.draw()).not.toContain('is larger than 5 MiB.')
  })

  it('opens the file picker, handles an empty selection, and recovers after an invalid replacement', async () => {
    const mine = model([node('api', 'service')])
    const panel = openPanel(mine)
    expect(panel.draw()).not.toContain('Which environment is this?')
    const picker = panel.input('compare-deployed-file')
    const click = vi.fn()
    expect(picker.ref).toBeDefined()
    picker.ref!.current = { click }
    panel.click('Choose a file…')
    expect(click).toHaveBeenCalledOnce()
    picker.change({ target: { value: '', files: [] } })
    expect(panel.draw()).not.toContain('role="status"')

    await panel.selectFile('warn-compose.yml', 'services:\n  api:\n    depends_on: [missing]', 'is not listed under services.')
    expect(panel.draw()).toContain('This diagram matches everything warn-compose.yml says.')
    expect(panel.environment('old scope')).toContain('value="old scope"')

    await panel.selectFile('invalid-compose.yml', 'volumes: {}', 'section found in the docker-compose file.')
    const invalid = panel.draw()
    expect(invalid).toContain('role="status"')
    expect(invalid).not.toMatch(/is not listed under services|Settled by|Add all missing/)

    await panel.selectFile('clean-compose.yml', apiOnly, 'This diagram matches everything clean-compose.yml says.')
    const recovered = panel.draw()
    expect(recovered).toContain('Choose another file… (clean-compose.yml)')
    expect(recovered).toContain('Settled by clean-compose.yml')
    expect(recovered).not.toMatch(/role="status"|old scope|Add all missing/)
    expect(useDiagram.getState().model).toBe(mine)
    expect(useDiagram.getState().history.past).toEqual([])
  })

  it('adds and removes individual blocks and connections only when selected', async () => {
    const mine = beforeChanges()
    const panel = openPanel(mine)
    panel.draw()
    await panel.selectFile('compose.yml', changedCompose, 'Add all missing')
    expect(useDiagram.getState().model).toBe(mine)
    expect(panel.rowButtons('api → worker')).toEqual([])

    panel.click('Add', 'api → cache')
    const withEdge = await panel.afterEdit(1)
    expect(withEdge.edges.map(({ from, to }) => [from, to])).toEqual([['cache', 'db'], ['api', 'cache']])
    expect(withEdge.nodes).toEqual(mine.nodes)

    panel.click('Add', 'worker (service)')
    const withWorker = await panel.afterEdit(2)
    const worker = withWorker.nodes.find(({ name }) => name === 'worker')
    expect(worker).toMatchObject({ name: 'worker', type: 'service' })
    expect(withWorker.edges).toEqual(withEdge.edges)
    panel.click('Add', 'api → worker')
    expect((await panel.afterEdit(3)).edges).toContainEqual(expect.objectContaining({ from: 'api', to: worker?.id }))

    panel.click('Remove', 'cache → db')
    const withoutEdge = await panel.afterEdit(4)
    expect(withoutEdge.edges.map(({ from, to }) => [from, to])).toEqual([['api', 'cache'], ['api', worker?.id]])
    expect(withoutEdge.nodes).toEqual(withWorker.nodes)

    panel.click('Remove', 'legacy (database)')
    const reconciled = await panel.afterEdit(5)
    expect(reconciled.nodes.map(({ name }) => name)).toEqual(['api', 'cache', 'db', 'worker'])
    expect(reconciled.edges).toEqual(withoutEdge.edges)
    expect(panel.draw()).toContain('This diagram matches everything compose.yml says.')
  })

  it('asks before removing a block that has a diagram inside', async () => {
    const entries = new Map<string, string>()
    const storage = { getItem: (key: string) => entries.get(key) ?? null, setItem: (key: string, value: string) => void entries.set(key, value), removeItem: (key: string) => void entries.delete(key) }
    const mine = model([node('api', 'service'), node('legacy', 'database')])
    saveSaved(savedWith([
      stored('top', 'Shop', mine.nodes, { systemId: 's1' }),
      stored('inside', 'Legacy, inside', [node('table', 'database')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'legacy' } }),
    ], { systems: { s1: systemRecord('s1', 'Shop', 'top') }, open: 'top' }), storage)
    useDiagramStorage(storage)
    useDiagrams.getState().adopt({ id: 'top', name: 'Shop', viewport: null, listing: [] })
    const panel = openPanel(mine)
    panel.draw()
    await panel.selectFile('compose.yml', apiOnly, 'Remove something only if you know it is gone.')

    useUi.getState().setComparing(true, 'deployed')
    panel.click('Remove', 'legacy (database)')
    expect(useUi.getState().comparing).toBe(false)
    expect(useUi.getState().deleting).toMatchObject({ kind: 'blocks', blocks: [{ id: 'legacy' }], diagrams: 1 })
    expect(useDiagram.getState().model.nodes).toHaveLength(2)
  })

  it('adds everything missing in one undo step and leaves hand-drawn work and possible renames alone', async () => {
    const checkout = { ...node('checkout', 'service'), name: 'Checkout API' }
    const before = beforeChanges()
    const mine = model([...before.nodes, checkout], before.edges)
    const panel = openPanel(mine)
    panel.draw()
    const compose = changedCompose + '  checkout-api-v2:\n    depends_on: [db]\n'
    await panel.selectFile('compose.yml', compose, 'Rename Checkout API')
    panel.click('Add all missing')
    const added = await panel.afterEdit(1)
    expect(added.nodes.map(({ name }) => name)).toEqual(['api', 'cache', 'db', 'legacy', 'Checkout API', 'worker'])
    const names = new Map(added.nodes.map(({ id, name }) => [id, name]))
    expect(added.edges.map(({ from, to }) => [names.get(from), names.get(to)])).toEqual([
      ['cache', 'db'], ['api', 'cache'], ['api', 'worker'],
    ])
    expect(added.deployed).toMatchObject({ mappings: {}, last: { unresolved: 4, partial: true } })

    // What is left needs a decision for each row, so there is nothing to add in bulk.
    expect(panel.draw()).not.toContain('Add all missing')
    expect(panel.draw()).toContain('Rename Checkout API')

    expect(useDiagram.getState().history.past).toEqual([mine])
    useDiagram.getState().undo()
    expect(useDiagram.getState().model).toEqual(mine)
  })

  it('lists each value the file gives differently and takes only the one that is chosen', async () => {
    const imported = { '': { origin: 'imported', tool: 'deployed file' } } as const
    const mine = model([node('api', 'service', { instances: 3 }), { ...node('web', 'service'), props: {}, evidence: imported }, node('db', 'database', { replicas: 2 })])
    const panel = openPanel(mine)
    panel.draw()
    const compose = 'services:\n  api:\n    scale: 1\n  web:\n    scale: 2\n  db:\n    image: postgres:17\n'
    await panel.selectFile('compose.yml', compose, 'Different in compose.yml')
    expect(panel.rowButtons('api · Instances: 3 → 1')).toHaveLength(1)
    expect(panel.rowButtons('web · Instances: unknown → 2')).toHaveLength(1)
    // The file does not say how many replicas the database has, so that is no difference.
    expect(panel.draw()).not.toContain('Replicas:')
    expect(panel.draw()).not.toContain('Add all missing')

    panel.click('Use 1', 'api')
    const changed = await panel.afterEdit(1)
    expect(changed.nodes.map(({ props }) => props.instances)).toEqual([1, undefined, undefined])
    expect(changed.nodes[0]?.evidence).toEqual({ instances: { origin: 'imported', tool: DEPLOYED_SOURCE } })
    expect(changed.nodes[2]).toEqual(mine.nodes[2])
    expect(changed.deployed?.last).toMatchObject({ unresolved: 1 })
    useDiagram.getState().undo()
    expect(useDiagram.getState().model).toEqual(mine)
  })

  it('does not call a question settled because the file leaves out what it is about', async () => {
    const panel = openPanel(model([node('api', 'service', { instances: 2 }), node('db', 'database')], [edge('api', 'db')]))
    panel.draw()
    await panel.selectFile('compose.yml', 'services:\n  api:\n    scale: 1\n    depends_on: [db]\n  db:\n    image: postgres:17\n', 'Settled by compose.yml')
    expect(panel.draw()).toContain('Nothing is settled')
    // Fewer instances is what the file does say, so the question it raises is shown.
    expect(panel.draw()).toMatch(/Added by compose\.yml.*What happens when this instance dies\?/)
  })

  it('offers no bulk action when the file only lacks what was drawn by hand', async () => {
    const panel = openPanel(model([node('api', 'service'), node('db', 'database')], [edge('api', 'db')]))
    panel.draw()
    await panel.selectFile('compose.yml', 'services:\n  api: {}\n  db:\n    image: postgres:17', 'Remove something only if you know it is gone.')
    expect(panel.draw()).not.toContain('Add all missing')
  })

  it('shows the differences of a view-only diagram without any way to change it', async () => {
    // Server rendering reads a store's initial state.
    const ui = useUi.getInitialState()
    ui.viewOnly = true
    try {
      const workers = [{ ...node('east', 'service'), name: 'Billing batch east' }, { ...node('west', 'service'), name: 'Billing batch west' }]
      const before = beforeChanges()
      const panel = openPanel(model([...before.nodes, ...workers, { ...node('checkout', 'service'), name: 'Checkout API' }], before.edges))
      panel.draw()
      await panel.selectFile('compose.yml', changedCompose.replace('  api:\n', '  api:\n    scale: 4\n') + '  billing-batch: {}\n  checkout-api-v2: {}\n', 'This diagram is view-only.')
      for (const row of ['api · Instances', 'worker (service)', 'api → cache', 'cache → db', 'legacy (database)', 'checkout-api-v2']) expect(panel.rowButtons(row)).toEqual([])
      expect(panel.draw()).not.toMatch(/Add all missing|This is Billing batch/)
    } finally {
      ui.viewOnly = false
    }
  })

  it('turns an explicit ambiguity choice into a rename for the selected block and environment', async () => {
    const east = { ...node('east', 'service'), name: 'Orders worker east' }
    const west = { ...node('west', 'service'), name: 'Orders worker west', about: { owner: 'Orders team' } }
    const mine = model([east, west])
    const panel = openPanel(mine)
    panel.draw()
    await panel.selectFile('compose.yml', 'services:\n  orders-worker: {}', 'This is Orders worker west')
    expect(panel.environment('  staging  ')).toContain('This is Orders worker east')
    panel.click('This is Orders worker west')
    const confirmed = panel.draw()
    expect(confirmed).toContain('Rename Orders worker west')
    expect(confirmed).not.toMatch(/Ambiguous names|Rename Orders worker east/)
    expect(useDiagram.getState().model).toBe(mine)

    panel.click('Rename Orders worker west')
    const renamed = await panel.afterEdit(1)
    expect(renamed.nodes).toEqual([east, { ...west, name: 'orders-worker', evidence: { '': { origin: 'imported', tool: DEPLOYED_SOURCE } } }])
    expect(renamed.layout).toEqual(mine.layout)
    expect(renamed.deployed).toMatchObject({
      scope: 'compose:staging',
      mappings: { 'compose:staging:service:ordersworker': 'west' },
    })
  })

  it('puts differences aside per environment and brings back only the selected resource', async () => {
    const mine = {
      ...model([node('api', 'service')]),
      deployed: { scope: 'compose:production', mappings: {}, ignored: ['compose:production:cache:cache'] },
    }
    const panel = openPanel(mine)
    panel.draw()
    await panel.selectFile('compose.yml', changedCompose, 'Put aside')
    expect(panel.environment('production')).toContain('cache</strong> (cache) — put aside on purpose')
    expect(panel.environment('staging')).not.toContain('put aside on purpose')
    expect(panel.draw()).toContain('Replace saved memory from compose:production')

    // Blocked until explicitly confirmed.
    panel.click('Put aside', 'cache (cache)')
    expect(useDiagram.getState().history.past).toHaveLength(0)

    panel.input('compare-deployed-replace-scope').change({ target: { value: '', checked: true } })
    panel.draw()
    panel.click('Put aside', 'cache (cache)')
    expect((await panel.afterEdit(1)).deployed).toEqual({
      scope: 'compose:staging', mappings: {}, ignored: ['compose:staging:cache:cache'],
    })
    panel.click('Put aside', 'worker (service)')
    expect((await panel.afterEdit(2)).deployed?.ignored).toEqual(['compose:staging:cache:cache', 'compose:staging:service:worker'])
    panel.click('Bring back', 'cache (cache)')
    const restored = await panel.afterEdit(3)
    expect(restored.deployed?.ignored).toEqual(['compose:staging:service:worker'])
    expect(restored.nodes).toEqual(mine.nodes)
    expect(panel.draw()).toContain('worker</strong> (service) — put aside on purpose')
    expect(panel.draw()).not.toContain('cache</strong> (cache) — put aside on purpose')
  })

  it('carries the bundled cloud pack into the diagram when accepting a Terraform resource', async () => {
    const panel = openPanel(model())
    panel.draw()
    await panel.selectFile('snapshot.json', JSON.stringify({
      format_version: '1.0',
      values: { root_module: { resources: [{ address: 'aws_s3_bucket.logs', type: 'aws_s3_bucket', name: 'logs' }] } },
    }), '(s3)')
    expect(useDiagram.getState().model.packs.map(({ id }) => id)).toEqual(['core'])

    panel.click('Add', 'logs (s3)')
    const imported = await panel.afterEdit(1)
    expect(imported.nodes).toEqual([expect.objectContaining({ name: 'logs', type: 's3' })])
    expect(imported.packs.map(({ id }) => id)).toEqual(['core', 'aws'])
    expect(imported.deployed?.scope).toBe('terraform')
  })

  it('resets ambiguity picks when switching environments and keeps comparison frozen with explicit re-check when stale', async () => {
    const east = { ...node('east', 'service'), name: 'Orders worker east' }
    const west = { ...node('west', 'service'), name: 'Orders worker west' }
    const mine = model([east, west])
    const panel = openPanel(mine)
    panel.draw()
    await panel.selectFile('compose.yml', 'services:\n  orders-worker: {}', 'This is Orders worker west')
    panel.environment('staging')
    panel.click('This is Orders worker west')
    expect(panel.draw()).toContain('Rename Orders worker west')

    // Changing environment clears the previous pick instead of carrying it into another scope.
    const switched = panel.environment('production')
    expect(switched).toContain('This is Orders worker east')
    expect(switched).not.toContain('Rename Orders worker west')

    // External edit marks the comparison stale and freezes diff against reviewBase until Re-check.
    const edited = { ...mine, nodes: [{ ...east, name: 'Orders worker renamed externally' }, west] }
    useDiagram.getState().commitDraft(mine, edited)
    const staleHtml = panel.draw()
    expect(staleHtml).toContain('The base diagram changed. Re-check to update this comparison before applying edits.')
    expect(staleHtml).not.toContain('Orders worker renamed externally')

    panel.click('Re-check')
    const rechecked = panel.draw()
    expect(rechecked).not.toContain('The base diagram changed.')
    expect(rechecked).toContain('Orders worker renamed externally')
  })

  // The whole-PR review reads a file that already names where it was taken from, so the environment
  // must not take that name twice over: the field starts empty, and starts over for a second file.
  it('starts the environment empty, and starts it over for a second file', async () => {
    const panel = openPanel(model([node('api', 'service')]))
    panel.draw()
    await panel.selectFile('compose.yml', apiOnly, 'This diagram matches everything compose.yml says.')
    // Empty, and not the source's own word: the scope reads `compose:production` once named, not `compose:compose`.
    expect(panel.value('compare-deployed-scope')).toBe('')

    panel.environment('production')
    expect(panel.value('compare-deployed-scope')).toBe('production')

    await panel.selectFile('other.yml', apiOnly, 'This diagram matches everything other.yml says.')
    expect(panel.value('compare-deployed-scope')).toBe('')
  })
})
