import { describe, expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import type { PackManifest } from '../packs/types.ts'
import type { StoredDiagram } from '../io/storage.ts'
import { model, node } from '../testing/fixtures.ts'
import { contextLayoutOf } from './overviewLayout.ts'
import { derivedPathsOf, journeySummariesOf, overviewWordsOf } from './overviewJourneys.ts'
import { compactContextOf } from './systemOverview.ts'
import type { SystemContext } from './systemOverview.ts'
import { blockRowsOf, countBlocksOf, overviewDataOf, systemContextOf } from './systemOverview.ts'
import type { ContextParticipant } from './systemOverview.ts'

/** A block that says its own name, the way a drawn one does. */
const named = (id: string, type: string, name = id) => ({ ...node(id, type), name })

/** Core is always active, so every reading sees the kinds it names. */
const CORE_ONLY = (): readonly PackManifest[] => [core]

const CUSTOM_KIND: PackManifest = {
  id: 'custom',
  name: 'This drawing',
  version: '1.0.0',
  description: 'Types the drawing defines.',
  palette: [{ type: 'phoneBanker', label: 'Phone banker', colour: '#2f9e6e', category: 'People', extends: 'user' }],
}

/** An authored context like the payments example: people, an intermediary, the system, its dependencies. */
function paymentsTop(): StoredDiagram {
  const nodes = [
    named('shopper', 'user', 'Shopper'),
    named('store', 'externalSystem', "Merchant's online store"),
    named('platform', 'softwareSystem', 'Payments platform'),
    named('network', 'externalSystem', 'Card network'),
    named('issuer', 'externalSystem', 'Issuing bank'),
    named('mail', 'externalSystem', 'Email provider'),
    named('hermit', 'user', 'Hermit'),
  ]
  return {
    ...storedDiagramOf(nodes),
    model: {
      ...model(nodes, [
        { id: 'e1', from: 'shopper', to: 'store', props: { interaction: 'uses' } },
        { id: 'e2', from: 'store', to: 'platform', props: {} },
        { id: 'e3', from: 'platform', to: 'network', props: { interaction: 'sends' } },
        { id: 'e4', from: 'network', to: 'issuer', props: { interaction: 'sends' } },
        { id: 'e5', from: 'platform', to: 'mail', props: { interaction: 'sends' } },
      ]),
      level: 'system-context',
    },
  }
}

function storedDiagramOf(nodes: ReturnType<typeof named>[], over: Partial<StoredDiagram> = {}): StoredDiagram {
  return { id: 'top', name: 'Top', model: model(nodes), viewport: { x: 0, y: 0, zoom: 1 }, savedAt: 1, systemId: '', parent: null, ...over }
}

const byName = (participants: readonly ContextParticipant[], name: string) => participants.find((one) => one.name === name)!

describe('the parts a drawing counts', () => {
  it('leaves stand-ins, notes and groups out', () => {
    const nodes = [
      named('api', 'service', 'API'),
      { ...named('db-si', 'database', 'Store'), standIn: { diagram: 'other', block: 'db' } },
      named('words', 'note', 'A note'),
      named('box', 'group', 'A group'),
    ]
    const drawing = { ...model(nodes), layout: { api: { x: 0, y: 0, w: 200, h: 64 }, 'db-si': { x: 0, y: 0, w: 200, h: 64 }, words: { x: 0, y: 0, w: 200, h: 64 }, box: { x: 0, y: 0, w: 200, h: 64 } } }
    expect(countBlocksOf(drawing)).toBe(1)
  })

  it('names the blocks in reading order, with their type in words and what they open', () => {
    const drawing = {
      ...model([named('queue-b', 'fastQueue', 'Events'), named('api', 'service', 'Charge API')]),
      layout: { api: { x: 240, y: 0, w: 200, h: 64 }, 'queue-b': { x: 0, y: 0, w: 200, h: 64 } },
      blocks: [{ type: 'fastQueue', label: 'Fast queue', colour: '#333', category: 'Queues', extends: 'queue' }],
    }
    // The drawing's own kinds reach the reading the way the app gives them: as the custom pack beside core.
    const rows = blockRowsOf(drawing, [core, { ...CUSTOM_KIND, palette: drawing.blocks }])
    expect(rows.map((row) => row.id)).toEqual(['queue-b', 'api'])
    expect(rows[0]).toMatchObject({ name: 'Events', typeLabel: 'Fast queue' })
    expect(rows[1]).toMatchObject({ name: 'Charge API', typeLabel: 'Service' })
  })
})

describe('the system the overview reads', () => {
  const top = storedDiagramOf([named('api', 'service', 'API')])
  const child = { ...storedDiagramOf([named('db', 'database', 'Store')]), id: 'inside', name: 'API, inside', parent: { diagramId: 'top', blockId: 'api' } }
  const grandchild = { ...storedDiagramOf([named('col', 'cache', 'Cache')]), id: 'deeper', name: 'Store, inside', parent: { diagramId: 'inside', blockId: 'db' } }
  const stray = storedDiagramOf([named('other', 'service', 'Other')])

  it('reads nothing when no diagram is open', () => {
    expect(overviewDataOf([top], null)).toBeNull()
    expect(overviewDataOf([top], 'gone')).toBeNull()
  })

  it('orders the diagrams from the top down, with the depth and parent of each, and the counts', () => {
    const read = overviewDataOf([child, grandchild, top, stray], 'deeper', { questionsOf: (diagram) => (diagram.id === 'top' ? 3 : 0) })!
    expect(read.system.rootDiagramId).toBe('top')
    expect(read.system.currentDiagramId).toBe('deeper')
    expect(read.system.diagrams.map((row) => [row.id, row.depth])).toEqual([
      ['top', 0],
      ['inside', 1],
      ['deeper', 2],
    ])
    expect(read.system.diagrams[1]).toMatchObject({ parentId: 'top', parentBlockId: 'api' })
    expect(read.system.blocks).toBe(3)
    expect(read.system.questions).toBe(3)
    expect(read.members.map((one) => one.id)).toEqual(['top', 'inside', 'deeper'])
  })

  it('names the system after the system kept, not the top diagram', () => {
    const read = overviewDataOf([top], 'top', { systemName: 'Orders platform' })!
    expect(read.system.name).toBe('Orders platform')
    expect(overviewDataOf([top], 'top')!.system.name).toBe('Top')
  })
})

describe('the context of an authored system-context drawing', () => {
  const deeper = { ...storedDiagramOf([named('ops', 'client', 'Ops console'), named('svc', 'service', 'Payment service')]), id: 'containers', name: 'The containers', parent: { diagramId: 'top', blockId: 'platform' } }

  it('keeps the drawn joins with their direction and words, and says who is direct, indirect or alone', () => {
    const context = systemContextOf([paymentsTop()], CORE_ONLY)
    expect(context.authored).toBe(true)
    expect(byName(context.participants, 'Payments platform').role).toBe('system')
    expect(byName(context.participants, 'Shopper').role).toBe('person')
    expect(byName(context.participants, 'Shopper').indirect).toBe(true)
    expect(byName(context.participants, "Merchant's online store").indirect).toBe(false)
    expect(byName(context.participants, 'Card network').indirect).toBe(false)
    expect(byName(context.participants, 'Issuing bank').indirect).toBe(true)
    expect(byName(context.participants, 'Hermit').unconnected).toBe(true)
    expect(byName(context.participants, 'Email provider').indirect).toBe(false)

    const shopperToStore = context.relations.find((one) => one.from.endsWith(':shopper') && one.to.endsWith(':store'))
    expect(shopperToStore?.label).toBe('uses')
    const platformToNetwork = context.relations.find((one) => one.from.endsWith(':platform') && one.to.endsWith(':network'))
    expect(platformToNetwork).toBeDefined()
    expect(context.relations.some((one) => one.from.endsWith(':platform') && one.to.endsWith(':issuer'))).toBe(false)
  })

  it('lists the people and dependencies the deeper drawings have that the context does not name', () => {
    const context = systemContextOf([paymentsTop(), deeper], CORE_ONLY)
    expect(context.unshown.map((one) => one.name)).toEqual(['Ops console'])
    expect(context.unshown[0]).toMatchObject({ role: 'client', target: { diagramId: 'containers', blockId: 'ops' } })
  })

  it('resolves a kind the drawing defines to the person it extends', () => {
    const banker = named('banker', 'phoneBanker', 'Phone banker')
    const top = {
      ...storedDiagramOf([banker, named('sys', 'softwareSystem', 'Bank')]),
      model: { ...model([banker, named('sys', 'softwareSystem', 'Bank')], [{ id: 'e', from: 'banker', to: 'sys', props: { interaction: 'uses' } }]), level: 'system-context' as const },
    }
    const context = systemContextOf([top], () => [core, CUSTOM_KIND])
    expect(byName(context.participants, 'Phone banker')).toMatchObject({ role: 'person', typeLabel: 'Phone banker' })
  })
})

describe('a context derived when no system context is drawn', () => {
  const dense = {
    ...storedDiagramOf([
      named('patient', 'user', 'Patient'),
      named('desk', 'client', 'Front desk app'),
      named('portal', 'client', 'Patient web portal'),
      named('booking', 'service', 'Booking service'),
      named('records', 'database', 'Records'),
      named('insurer', 'externalSystem', 'Insurer'),
      named('clearing', 'externalSystem', 'Clearing house'),
    ]),
    name: 'Hospital appointments',
    id: 'hosp',
  }
  dense.model.edges.push(
    { id: 'd1', from: 'patient', to: 'desk', props: { interaction: 'uses' } },
    { id: 'd2', from: 'desk', to: 'booking', props: {} },
    { id: 'd3', from: 'portal', to: 'booking', props: {} },
    { id: 'd4', from: 'booking', to: 'insurer', props: { interaction: 'sends' } },
    { id: 'd5', from: 'insurer', to: 'clearing', props: { interaction: 'sends' } },
  )
  const again = {
    ...storedDiagramOf([named('patient2', 'user', 'Patient'), named('billing', 'service', 'Billing')]),
    id: 'billing',
    name: 'Billing, inside',
    parent: { diagramId: 'hosp', blockId: 'booking' } as StoredDiagram['parent'],
  }
  again.model.edges.push({ id: 'b1', from: 'patient2', to: 'billing', props: {} })

  it('stands one box for the system and joins every participant to it, once each by name', () => {
    const context = systemContextOf([dense, again], CORE_ONLY)
    expect(context.authored).toBe(false)
    expect(context.unshown).toEqual([])
    const system = context.participants.find((one) => one.role === 'system')!
    expect(system.name).toBe('Hospital appointments')
    expect(system.target).toEqual({ diagramId: 'hosp' })

    const patient = byName(context.participants, 'Patient')
    expect(patient.target).toEqual({ diagramId: 'hosp', blockId: 'patient' })
    expect(context.participants.filter((one) => one.name === 'Patient')).toHaveLength(1)

    const joinsOfPatient = context.relations.filter((one) => one.from === patient.id || one.to === patient.id)
    expect(joinsOfPatient.map((one) => [one.from, one.to])).toEqual([
      [patient.id, expect.stringContaining('desk')],
      [patient.id, system.id],
    ])

    const deskToSystem = context.relations.find((one) => one.from.endsWith(':desk'))
    expect(deskToSystem?.to).toBe(system.id)
    const bookingToInsurer = context.relations.find((one) => one.from === system.id && one.to.endsWith(':insurer'))
    expect(bookingToInsurer?.label).toBe('sends')
    expect(byName(context.participants, 'Clearing house').indirect).toBe(true)
    expect(byName(context.participants, 'Insurer').indirect).toBe(false)
    expect(byName(context.participants, 'Booking service')).toBeUndefined()
  })
})

describe('what the system says of itself', () => {
  const withFlows = (flows: unknown[], over: Partial<StoredDiagram> = {}): StoredDiagram => ({
    ...storedDiagramOf([named('api', 'service', 'API')]),
    ...over,
    model: { ...storedDiagramOf([named('api', 'service', 'API')]).model, flows: flows as never },
  })

  it('says nothing when nothing was written: no purpose, no journeys, no pretending', () => {
    const words = overviewWordsOf([withFlows([])])
    expect(words.purpose).toBeNull()
    expect(words.journeys).toEqual([])
    expect(words.chosen).toBe(false)
  })

  it('reads the chosen journeys in the order kept, dropping a reference to what is gone', () => {
    const top = withFlows([{ id: 'keep', name: 'A tap to a confirmation email', steps: [] }], { id: 'top', name: 'Top' })
    const other = withFlows([{ id: 'gone', name: 'A journey that was taken out', steps: [] }], { id: 'other', name: 'Other', parent: { diagramId: 'top', blockId: 'api' } })
    const words = overviewWordsOf([
      { ...top, model: { ...top.model, overview: { purpose: 'Moves money.', journeys: [{ diagram: 'other', flow: 'missing' }, { diagram: 'top', flow: 'keep' }] } } },
      other,
    ])
    expect(words.purpose).toBe('Moves money.')
    expect(words.chosen).toBe(true)
    expect(words.journeys.map((one) => [one.diagramId, one.flowId])).toEqual([['top', 'keep']])
  })

  it('falls back to recorded order, drawing by drawing, when nothing was chosen', () => {
    const top = withFlows([{ id: 'f1', name: 'First recorded', steps: [] }, { id: 'f2', name: 'Second recorded', steps: [] }], { id: 'top', name: 'Top' })
    const child = withFlows([{ id: 'c1', name: 'Deeper', steps: [] }], { id: 'child', name: 'Child', parent: { diagramId: 'top', blockId: 'api' } })
    const words = overviewWordsOf([top, child])
    expect(words.chosen).toBe(false)
    expect(words.journeys.map((one) => one.name)).toEqual(['First recorded', 'Second recorded', 'Deeper'])
  })

  it('never makes a purpose of a drawn note', () => {
    const drawn = {
      ...storedDiagramOf([named('words', 'note', 'Drawn as one whole here'), named('api', 'service', 'API')]),
    }
    expect(overviewWordsOf([drawn]).purpose).toBeNull()
  })
})

describe('the journeys as the overview tells them', () => {
  const told = (flows: unknown[], over: Partial<StoredDiagram> = {}): StoredDiagram => ({
    ...storedDiagramOf([named('api', 'service', 'API')]),
    model: { ...storedDiagramOf([named('api', 'service', 'API')]).model, flows: flows as never },
    ...over,
  })

  it('sums a recording up: its beats, its start, its conclusion', () => {
    const diagram = told([
      {
        id: 'f1',
        name: 'A tap to a confirmation email',
        steps: [
          { id: 's1', type: 'intro', caption: 'Someone taps pay.' },
          { id: 's2', type: 'message', caption: 'The app asks for a charge.' },
          { id: 's3', type: 'conclusion', caption: 'Paid; the receipt follows.' },
        ],
      },
    ])
    const summaries = journeySummariesOf([diagram], overviewWordsOf([diagram]))
    expect(summaries).toHaveLength(1)
    expect(summaries[0]).toMatchObject({ name: 'A tap to a confirmation email', steps: 3, variants: 0, start: 'Someone taps pay.', outcome: 'Paid; the receipt follows.' })
  })

  it('counts the variants recorded beside a telling', () => {
    const diagram = told([{ id: 's1', type: 'intro', caption: 'Tap.' }], {
      model: {
        ...storedDiagramOf([named('api', 'service', 'API')]).model,
        flows: [
          { id: 'f1', name: 'Main telling', steps: [{ id: 's1', type: 'intro', caption: 'Tap.' }] },
          { id: 'f2', name: 'When the card is refused', base: 'f1', branchAfter: 0, steps: [{ id: 'v1', type: 'fallback', caption: 'Refused.' }] },
        ],
      } as never,
    })
    const summaries = journeySummariesOf([diagram], overviewWordsOf([diagram]))
    expect(summaries[0]).toMatchObject({ steps: 1, variants: 1 })
  })

  it('traces one path per way a person reaches out, stopping where everything funnels into the system', () => {
    const people: ContextParticipant[] = [
      { id: 'patient', name: 'Patient', role: 'person', typeLabel: null, indirect: false, unconnected: false, target: { diagramId: 'hosp', blockId: 'patient' } },
      { id: 'app', name: 'Patient mobile app', role: 'client', typeLabel: null, indirect: false, unconnected: false, target: { diagramId: 'hosp', blockId: 'patientApp' } },
      { id: 'web', name: 'Patient web portal', role: 'client', typeLabel: null, indirect: false, unconnected: false, target: { diagramId: 'hosp', blockId: 'patientWeb' } },
      { id: 'sys', name: 'Hospital appointments', role: 'system', typeLabel: null, indirect: false, unconnected: false, target: { diagramId: 'hosp' } },
    ]
    const relations = [
      { id: 'r1', from: 'patient', to: 'app', label: '' },
      { id: 'r2', from: 'patient', to: 'web', label: 'books' },
      { id: 'r3', from: 'app', to: 'sys', label: '' },
      { id: 'r4', from: 'web', to: 'sys', label: '' },
    ]
    const paths = derivedPathsOf(people, relations)
    expect(paths).toHaveLength(2)
    expect(paths[0]!.hops.map((hop) => hop.to)).toEqual(['Patient mobile app', 'Hospital appointments'])
    expect(paths[1]!.hops.map((hop) => [hop.to, hop.label])).toEqual([
      ['Patient web portal', 'books'],
      ['Hospital appointments', null],
    ])
    expect(paths[0]!.hops[0]).toMatchObject({ from: 'Patient', diagramId: 'hosp', toBlockId: 'patientApp' })
  })

  it('never repeats the tail of another path, and walks no further than three hops', () => {
    const people: ContextParticipant[] = [
      { id: 'p', name: 'Patient', role: 'person', typeLabel: null, indirect: false, unconnected: false, target: null },
      { id: 'hub', name: 'Hub', role: 'client', typeLabel: null, indirect: false, unconnected: false, target: null },
      { id: 'a', name: 'Service A', role: 'external', typeLabel: null, indirect: false, unconnected: false, target: null },
      { id: 'b', name: 'Service B', role: 'external', typeLabel: null, indirect: false, unconnected: false, target: null },
    ]
    const relations = [
      { id: 'r1', from: 'p', to: 'hub', label: '' },
      { id: 'r2', from: 'hub', to: 'a', label: '' },
      { id: 'r3', from: 'a', to: 'b', label: '' },
      { id: 'r4', from: 'b', to: 'hub', label: '' },
    ]
    const paths = derivedPathsOf(people, relations)
    expect(paths).toHaveLength(1)
    expect(paths[0]!.hops.map((hop) => hop.to)).toEqual(['Hub', 'Service A', 'Service B'])
  })
})

describe('where the context draws its participants', () => {
  it('stands the indirect ones beyond the direct ones, and no two on top of each other', () => {
    const people: ContextParticipant[] = [
      { id: 'p1', name: 'Shopper', role: 'person', typeLabel: null, indirect: false, unconnected: false, target: null },
      { id: 'p2', name: 'Store', role: 'external', typeLabel: null, indirect: false, unconnected: false, target: null },
      { id: 'p3', name: 'System', role: 'system', typeLabel: null, indirect: false, unconnected: false, target: null },
      { id: 'p4', name: 'Network', role: 'external', typeLabel: null, indirect: false, unconnected: false, target: null },
      { id: 'p5', name: 'Issuer', role: 'external', typeLabel: null, indirect: true, unconnected: false, target: null },
    ]
    const relations = [
      { id: 'r1', from: 'p1', to: 'p2', label: 'uses' },
      { id: 'r2', from: 'p2', to: 'p3', label: '' },
      { id: 'r3', from: 'p3', to: 'p4', label: 'sends' },
      { id: 'r4', from: 'p4', to: 'p5', label: 'sends' },
    ]
    const layout = contextLayoutOf(people, relations)
    const box = new Map(layout.nodes.map((one) => [one.id, one]))
    expect(box.get('p5')!.x).toBeGreaterThan(box.get('p4')!.x)
    for (let first = 0; first < layout.nodes.length; first++) {
      for (let second = first + 1; second < layout.nodes.length; second++) {
        const a = layout.nodes[first]!
        const b = layout.nodes[second]!
        const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y
        expect(apart, `${a.id} and ${b.id} overlap`).toBe(true)
      }
    }
    // The long join from the person to the far outside is led under the drawing, through the gaps
    // between the columns, so it crosses no box; the neighbours stay straight.
    const long = layout.edges.find((edge) => edge.id === 'r1')!
    expect(long.points.length).toBe(6)
    for (const id of ['r2', 'r3', 'r4']) expect(layout.edges.find((edge) => edge.id === id)!.points.length).toBe(2)
    expect(layout.width).toBeGreaterThan(0)
    expect(layout.height).toBeGreaterThan(0)
  })
})

describe('the context at a first glance', () => {
  const person = (id: string, name: string): ContextParticipant => ({ id, name, role: 'person', typeLabel: null, indirect: false, unconnected: false, target: { diagramId: 'd', blockId: id } })
  const other = (id: string, name: string, role: ContextParticipant['role']): ContextParticipant => ({ id, name, role, typeLabel: null, indirect: false, unconnected: false, target: { diagramId: 'd', blockId: id } })

  it("folds the app of a person into the join it carries, so the first glance holds no middleman", () => {
    const context: SystemContext = {
      authored: false,
      participants: [person('p', 'Patient'), other('app', 'Patient mobile app', 'client'), other('sys', 'Hospital', 'system'), other('net', 'HL7 bus', 'external')],
      relations: [
        { id: 'r1', from: 'p', to: 'app', label: 'uses' },
        { id: 'r2', from: 'app', to: 'sys', label: '' },
        { id: 'r3', from: 'sys', to: 'net', label: 'HL7 order' },
      ],
      unshown: [],
    }
    const { shown, hidden } = compactContextOf(context)
    expect(hidden).toBe(1)
    expect(shown.participants.map((one) => one.name)).toEqual(['Patient', 'Hospital', 'HL7 bus'])
    const join = shown.relations.find((one) => one.from.startsWith('p'))!
    expect(join.to).toBe('sys')
    expect(join.label).toBe('uses')
    expect(shown.relations.some((one) => one.label === 'HL7 order')).toBe(true)
  })

  it('keeps the system, the people and the most-joined when even the compact map would overflow', () => {
    const participants = [person('p', 'Patient'), other('sys', 'Hospital', 'system')]
    for (let at = 0; at < 14; at++) participants.push(other(`ext${at}`, `Outside ${at}`, 'external'))
    const relations = participants.filter((one) => one.role === 'external').map((one, at) => ({ id: `r${at}`, from: 'sys', to: one.id, label: '' }))
    const { shown, hidden } = compactContextOf({ authored: false, participants, relations, unshown: [] }, 8)
    expect(shown.participants.some((one) => one.role === 'system')).toBe(true)
    expect(shown.participants.some((one) => one.role === 'person')).toBe(true)
    expect(shown.participants.length).toBeLessThanOrEqual(8)
    expect(hidden).toBe(8)
  })

  it('changes nothing for a context that already fits', () => {
    const context: SystemContext = {
      authored: true,
      participants: [person('s', 'Shopper'), other('sys', 'Platform', 'system'), other('net', 'Network', 'external')],
      relations: [{ id: 'r1', from: 's', to: 'sys', label: 'buys' }],
      unshown: [],
    }
    const { shown, hidden } = compactContextOf(context)
    expect(hidden).toBe(0)
    expect(shown.participants).toHaveLength(3)
    expect(shown.relations).toHaveLength(1)
  })
})
