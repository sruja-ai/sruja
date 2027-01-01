import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { shareServiceIs } from '../io/share.ts'
import { noteShare, shareOf } from '../io/shareRecords.ts'
import { UNTITLED_DIAGRAM } from '../io/storage.ts'
import type { StorageLike } from '../io/storage.ts'
import { counted } from '../model/notes.ts'
import { packExamples } from '../packs/exampleCatalog.ts'
import { core } from '../packs/core/manifest.ts'
import { manifest as componentDesign } from '../packs/componentDesign/manifest.ts'
import { manifest as gcpDataLake } from '../packs/gcpDataLake/manifest.ts'
import { model, node } from '../testing/fixtures.ts'
import { bundledPackExamples, ordersExample, packSamplesFor, openDescribed, openDescribedMermaid, openExample } from './examples.ts'
import { createDiagramsState, diagramsKept, systemsKept, useDiagrams, useDiagramStorage } from './diagrams.ts'
import { createInitialState, useDiagram } from './store.ts'
import { setOrigin } from './teamLinks.ts'
import { useUi } from './ui.ts'
import { useWalkthrough } from './walkthrough.ts'
import { useUndoStorage } from './undoKeeper.ts'

function standIn(): StorageLike {
  const entries = new Map<string, string>()
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    removeItem: (key) => void entries.delete(key),
  }
}

beforeEach(() => {
  useDiagram.setState(createInitialState(), true)
  useDiagrams.setState(createDiagramsState(), true)
  useDiagramStorage(standIn())
  useUndoStorage(standIn())
  useUi.setState({ toasts: [] })
})

describe('the examples', () => {
it('keep the chosen journeys of a described system pointing at their new ids', async () => {
    // A bundle whose root names one of the diagrams beside it as the journey that stands for the
    // system's outcomes — the way the shipped payments example does (roadmap #206).
    const rootId = 'pay-top'
    const bundle = JSON.stringify({
      diagrams: [
        { id: rootId, name: 'Payments platform', model: { ...model([node('platform', 'softwareSystem')]), overview: { purpose: 'Moves money.', journeys: [{ diagram: 'inner', flow: 'f1' }] } } },
        { id: 'inner', name: 'Payment service, inside', model: model([node('chargeApi', 'service')]) },
      ],
    })
    useUi.setState({ saved: 'unsaved' })
    await useDiagram.getState().replace(model([node('scratch', 'service')]))

    const where = await openExample({ name: 'Payments platform', model: JSON.parse(bundle).diagrams[0].model, others: [{ id: 'inner', name: 'Payment service, inside', model: JSON.parse(bundle).diagrams[1].model }] })
    expect(where).toBe('new')

    const diagrams = diagramsKept()
    const root = diagrams.find((one) => one.model.overview !== undefined)
    expect(root).toBeDefined()
    const inner = diagrams.find((one) => one.id !== root!.id)!
    // The journey names the new id of the diagram that records it, so the choice still resolves.
    expect(root!.model.overview!.journeys).toEqual([{ diagram: inner.id, flow: 'f1' }])
  })

  it('builds the core example for the walkthrough', () => {
    const orders = ordersExample()

    expect(orders.packName).toBe('Core cloud backend')
    expect(orders.model.nodes.length).toBe(7)
  })

  it('go on with the sample of each pack that has one, named after its pack', () => {
    const samples = packSamplesFor([componentDesign, gcpDataLake])

    expect(samples.map((sample) => [sample.id, sample.packName, sample.model.nodes.length])).toEqual([
      ['component-booking', 'Component design', 10],
      ['gcp-data-lake', 'GCP data lake', 27],
    ])
  })

  it('list, between them, every bundled pack that has a sample, switched on or not', async () => {
    const samples = [ordersExample(), ...await bundledPackExamples()]

    expect(samples.map((sample) => sample.id)).toEqual(['orders', 'aws-orders', 'azure-orders', 'component-booking', 'gcp-data-lake'])
    expect(samples[1]?.model.packs.map((ref) => ref.id)).toEqual(['core', 'aws'])
    expect(samples[2]?.model.packs.map((ref) => ref.id)).toEqual(['core', 'azure'])
    expect(samples[3]?.model.packs.map((ref) => ref.id)).toEqual(['core', 'component-design'])
    expect(samples[4]?.model.packs.map((ref) => ref.id)).toEqual(['core', 'gcp-data-lake'])
  })
})

describe('opening an example', () => {
  const lake = packSamplesFor([gcpDataLake]).find((sample) => sample.packId === 'gcp-data-lake')
  if (!lake) throw new Error('the data lake pack has no sample')

  it('takes the place of an empty, unnamed diagram, and its name', async () => {
    useDiagrams.getState().adopt({ id: 'd1', name: UNTITLED_DIAGRAM, viewport: null, listing: [] })

    expect(await openExample(lake)).toBe('in place')
    expect(useDiagram.getState().model.nodes.length).toBe(27)
    expect(useDiagrams.getState().name).toBe(lake.name)
    // It has an id of its own, so the canvas mounts afresh and fits it, and the empty one is gone.
    expect(useDiagrams.getState().id).not.toBe('d1')
    expect(diagramsKept().map((diagram) => diagram.name)).toEqual([lake.name])
  })

  it('opens without review, taking the place of the empty diagram', async () => {
    useDiagrams.getState().adopt({ id: 'd1', name: UNTITLED_DIAGRAM, viewport: null, listing: [] })
    useUi.getState().setTab('flows')

    expect(await openExample(lake)).toBe('in place')
    expect(useUi.getState()).toMatchObject({ tab: 'properties', reviewMarks: false })
  })

  it('opens as a new diagram beside any other, with nothing said against the one open', async () => {
    useDiagrams.getState().adopt({ id: 'd1', name: 'Work in progress', viewport: null, listing: [] })
    await useDiagram.getState().open(model([node('svc1', 'service')]))
    const before = useDiagram.getState().model
    useUi.getState().setTab('flows')

    expect(await openExample(lake)).toBe('new')
    expect(useUi.getState()).toMatchObject({ tab: 'properties', reviewMarks: false })
    expect(useDiagrams.getState().id).not.toBe('d1')
    expect(useDiagrams.getState().name).toBe(lake.name)
    expect(useDiagrams.getState().listing.map((diagram) => diagram.name)).toEqual(['Work in progress', lake.name])
    expect(useUi.getState().toasts.at(-1)?.message).toBe(`Opened "${lake.name}" as a new diagram.`)

    // The diagram that was open is kept as it was.
    await useDiagrams.getState().open('d1')
    expect(useDiagram.getState().model).toEqual(before)
  })

  // The walkthrough's bar offers over a sample by remembering which diagram was opened as one, never by reading a diagram's names.
  it('is remembered as a sample for the walkthrough’s offer; a system described in words is not', async () => {
    useDiagrams.getState().adopt({ id: 'd1', name: UNTITLED_DIAGRAM, viewport: null, listing: [] })

    expect(await openExample(lake)).toBe('in place')
    expect(useWalkthrough.getState().openedSample).toBe(useDiagrams.getState().id)

    expect(await openDescribed('Checkout API\n  Payments DB')).toBe('new')
    expect(useWalkthrough.getState().openedSample).not.toBe(useDiagrams.getState().id)
  })

  it('is a new diagram for one that is empty but named', async () => {
    useDiagrams.getState().adopt({ id: 'd1', name: 'Mine, even though empty', viewport: null, listing: [] })

    expect(await openExample(lake)).toBe('new')
    expect(useDiagrams.getState().listing.map((diagram) => diagram.name)).toEqual(['Mine, even though empty', lake.name])
  })
})

describe('opening an example on the blank system a first visit starts with', () => {
  const single = { name: 'Data lake', model: model([node('raw', 'database')]) }
  const bundle = {
    id: 'top',
    name: 'Orders',
    model: model([{ ...node('api', 'service'), opens: 'inside' }]),
    others: [{ id: 'inside', name: 'Orders API, inside', model: model([node('part', 'service')]) }],
  }
  const systemNames = () => Object.values(systemsKept().systems).map((system) => system.name)
  const diagramNames = () => diagramsKept().map((diagram) => diagram.name)

  beforeEach(async () => {
    await useDiagrams.getState().create()
    expect(systemNames()).toEqual(['Untitled system'])
  })

  it('leaves only the example, with the system named after it', async () => {
    expect(await openExample(single)).toBe('in place')
    expect(systemNames()).toEqual(['Data lake'])
    expect(diagramNames()).toEqual(['Data lake'])
  })

  it('leaves only the example when it has several diagrams', async () => {
    expect(await openExample(bundle)).toBe('in place')
    expect(systemNames()).toEqual(['Orders'])
    expect(diagramNames().toSorted()).toEqual(['Orders', 'Orders API, inside'])
  })

  it.each([
    ['one diagram', single, 'Data lake'],
    ['several diagrams', bundle, 'Orders'],
  ])('gives a second copy of an example with %s a name of its own', async (_, example, name) => {
    await openExample(example)
    await useDiagrams.getState().create()
    expect(await openExample(example)).toBe('in place')
    expect(systemNames().toSorted()).toEqual([name, `${name} (2)`])
  })

  it('keeps a blank system whose purpose is written', async () => {
    useDiagram.getState().setOverviewWords({ purpose: 'Takes orders.' })
    expect(await openExample(single)).toBe('new')
    expect(systemNames().toSorted()).toEqual(['Data lake', 'Untitled system'])
  })

  it('keeps a blank system a pack was switched on for, with the pack', async () => {
    const { id } = useDiagrams.getState()
    await useDiagram.getState().setPackActive(gcpDataLake.id, true)
    expect(await openExample(single)).toBe('new')
    expect(systemNames().toSorted()).toEqual(['Data lake', 'Untitled system'])
    expect(diagramsKept().find((diagram) => diagram.id === id)?.model.packs.map((pack) => pack.id)).toEqual([core.id, gcpDataLake.id])
  })

  it.each<[string, () => unknown]>([
    ['a block is added', () => useDiagram.getState().addBlock('service', { x: 0, y: 0 })],
    ['a purpose is written', () => useDiagram.getState().setOverviewWords({ purpose: 'Takes orders.' })],
    ['the diagram is renamed', () => useDiagrams.setState({ name: 'Checkout' })],
  ])('keeps the blank system when %s while the packs of the example load', async (_, edit) => {
    const { id } = useDiagrams.getState()
    let loaded = () => {}
    useDiagram.setState({ prepare: () => new Promise<void>((resolve) => (loaded = resolve)) })
    const opening = openExample(single)
    edit()
    const { model: edited } = useDiagram.getState()
    const { name } = useDiagrams.getState()
    loaded()

    expect(await opening).toBe('refused')
    expect(systemNames()).toEqual(['Untitled system'])
    expect(useDiagrams.getState()).toMatchObject({ id, name })
    expect(useDiagram.getState().model).toBe(edited)
    expect(useUi.getState().toasts.at(-1)?.message).toBe('The diagram on screen changed while another was opening. Please try again.')
  })

  it('keeps a blank system that was named', async () => {
    useDiagrams.getState().renameSystem(Object.keys(systemsKept().systems)[0]!, 'Payments')
    expect(await openExample(bundle)).toBe('new')
    expect(systemNames().toSorted()).toEqual(['Orders', 'Payments'])
  })
})

describe('opening an example on a blank system that has a link', () => {
  const example = { name: 'Data lake', model: model([node('raw', 'database')]) }
  const share = { id: 'abcdefghij123456', key: 'k'.repeat(43), word: 'w'.repeat(43), expiresAt: '2099-01-01T00:00:00.000Z', of: 'a-b' }
  let storage: StorageLike

  beforeEach(async () => {
    storage = standIn()
    vi.stubGlobal('localStorage', storage)
    useDiagramStorage(storage)
    await useDiagrams.getState().create()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    shareServiceIs('')
  })

  it('keeps the system, so Stop sharing still ends its link', async () => {
    const { id } = useDiagrams.getState()
    expect(noteShare(id, share)).toBe(true)

    expect(await openExample(example)).toBe('new')
    expect(diagramsKept().map((diagram) => diagram.id)).toContain(id)

    await useDiagrams.getState().open(id)
    useDiagram.getState().addBlock('service', { x: 0, y: 0 })
    shareServiceIs('https://share.example')
    const fetched = vi.fn(async (_url: string, _init?: RequestInit) => new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetched)
    expect(await useDiagrams.getState().stopSharing()).toEqual({ ok: true })
    expect(fetched).toHaveBeenCalledOnce()
    expect(String(fetched.mock.calls[0]![0])).toContain(share.id)
    expect(fetched.mock.calls[0]![1]?.method).toBe('DELETE')
    expect(shareOf(id)).toBeNull()
  })

  it('keeps the system when it came from a team link or was published to one', async () => {
    const { id } = useDiagrams.getState()
    setOrigin(id, { share: share.id, version: 1 })

    expect(await openExample(example)).toBe('new')
    expect(diagramsKept().map((diagram) => diagram.id)).toContain(id)
  })

  it('takes the place of a blank system when only another diagram has a link', async () => {
    noteShare('another', share)

    expect(await openExample(example)).toBe('in place')
  })
})

describe('a system described in words', () => {
  it('is drawn, laid out, and opened in place of an empty diagram that was never named', async () => {
    useDiagrams.setState(createDiagramsState(), true)
    useDiagrams.getState().adopt({ id: 'd1', name: UNTITLED_DIAGRAM, viewport: null, listing: [] })
    await useDiagram.getState().open(model([]))

    const said = await openDescribed(['Orders API', '  Orders DB'].join('\n'))

    expect(said).toBe('in place')
    expect(useDiagram.getState().model.nodes.map((n) => n.type)).toEqual(['service', 'database'])
    expect(useDiagram.getState().model.edges.map((e) => `${e.from}->${e.to}`)).toEqual(['svc1->db1'])
    // The layout is tidy's: the two blocks do not sit on top of each other.
    const svc = useDiagram.getState().model.layout['svc1']!
    const db = useDiagram.getState().model.layout['db1']!
    expect(db.x).toBeGreaterThan(svc.x)
    expect(useDiagrams.getState().name).toBe('Described system')
  })

  it('takes the name the person gave it, and draws the kinds they confirmed', async () => {
    useDiagrams.setState(createDiagramsState(), true)
    useDiagrams.getState().adopt({ id: 'd1', name: UNTITLED_DIAGRAM, viewport: null, listing: [] })
    await useDiagram.getState().open(model([]))

    const said = await openDescribed(['API gateway', '  Payments service'].join('\n'), ['loadBalancer'], 'Checkout')

    expect(said).toBe('in place')
    expect(useDiagrams.getState().name).toBe('Checkout')
    // The gateway stands where the guess said API gateway: the person looked and said otherwise.
    expect(useDiagram.getState().model.nodes.map((n) => n.type)).toEqual(['loadBalancer', 'service'])
  })

  it('is drawn from a flowchart pasted in Mermaid, its arrows connections, its boxes the kinds the words name', async () => {
    useDiagrams.setState(createDiagramsState(), true)
    useDiagrams.getState().adopt({ id: 'd1', name: UNTITLED_DIAGRAM, viewport: null, listing: [] })
    await useDiagram.getState().open(model([]))

    const said = await openDescribedMermaid(['flowchart TD', '  gate[API gateway]', '  db[Orders DB]', '  gate --> db'].join('\n'))

    expect(said).toBe('in place')
    expect(useDiagrams.getState().name).toBe('Described system')
    expect(useDiagram.getState().model.nodes.map((n) => n.type)).toEqual(['apiGateway', 'database'])
    expect(useDiagram.getState().model.edges.map((e) => `${e.from}->${e.to}`)).toEqual(['svc1->db1'])
  })
})

describe('the Library samples', () => {
  it('keeps Orders first and matches the lightweight catalog to every bundled drawing', async () => {
    const orders = ordersExample()
    const packs = await bundledPackExamples()
    expect(orders.packId).toBe(core.id)
    expect(orders.name).toBe('Orders system example')
    expect(packExamples).toEqual(packs.map(({ id, name, description, packId, packName, model }) => ({
      id, name, description, packId, packName, ...counted(model.nodes), scenarios: model.flows?.length ?? 0,
    })))
  })

  it('reports refusal without a success toast when opening an example fails to persist', async () => {
    useDiagrams.setState(createDiagramsState(), true)
    useDiagramStorage(standIn())
    await useDiagrams.getState().importModel(model([node('orig', 'service')]), 'Existing')
    const refusing: StorageLike = {
      ...standIn(),
      getItem: () => null,
      setItem: () => {
        throw new Error('full')
      },
    }
    useDiagramStorage(refusing)
    useUi.setState({ toasts: [] })

    const single = await openExample({ name: 'Sample A', model: model([node('a', 'service')]) })
    expect(single).toBe('refused')
    expect(useUi.getState().toasts.some((toast) => toast.tone === 'success')).toBe(false)

    useUi.setState({ toasts: [] })
    const bundle = await openExample({
      id: 'bundle-main',
      name: 'Bundle A',
      model: model([{ ...node('m', 'service'), opens: 'bundle-sub' }]),
      others: [{ id: 'bundle-sub', name: 'Sub', model: model([node('s', 'service')]) }],
    })
    expect(bundle).toBe('refused')
    expect(useUi.getState().toasts.some((toast) => toast.tone === 'success')).toBe(false)
  })
})
