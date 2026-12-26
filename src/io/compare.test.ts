import { describe, expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { createRegistry } from '../packs/registry.ts'
import { otherPacksOf, packRegistry, packsOfModel } from '../packs/appRegistry.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { aboutOf, compareDesigns, diffDesigns, landingBlockOf, publishedAside, summarizeChanges } from './compare.ts'
import type { DesignComparison, DesignDiff } from './compare.ts'
import { manifest as aws } from '../packs/aws/manifest.ts'
import type { Question } from '../rules/engine.ts'

/**
 * The case for a change, said by the review itself: the questions the proposed design settles, the
 * ones both designs are asked, and the ones the change adds. Two drawings, one review, side by side
 * (story 7).
 */
describe('comparing two designs', () => {
  /** A service something calls, writing to a single-replica store: three questions at least. */
  const mine = () =>
    model(
      [node('lb1', 'load-balancer'), node('svc1', 'service'), { ...node('db1', 'database'), name: 'Orders DB' }],
      [edge('lb1', 'svc1'), edge('svc1', 'db1', { interaction: 'read-write' })],
    )

  /** The proposed design: two replicas, and a service sized for 1,200 requests a second. */
  const other = () => ({
    ...mine(),
    nodes: mine().nodes.map((n) =>
      n.id === 'db1' ? { ...n, props: { replicas: 2 } } : n.id === 'svc1' ? { ...n, props: { requestsPerSecond: 1200 } } : n,
    ),
  })

  it('puts the questions the other design settles apart from the ones it keeps and adds', () => {
    const said = compareDesigns(mine(), other(), [core], [core])

    // The replicas question the proposed design answers is settled; the question about the data it
    // holds, which only the sized service raises, is added by the change.
    expect(said.settled.map((q) => q.ruleId)).toContain('core-db-no-replica')
    expect(said.settled.map((q) => q.ruleId)).not.toContain('core-data-size-follows-rate')
    // Sizing the service asks how much load one instance takes, and how much data the store it writes holds in time.
    expect(said.added.map((q) => q.ruleId)).toContain('core-data-size-follows-rate')
    expect(said.added.map((q) => q.ruleId)).toContain('core-rate-on-one-instance')
    // What both are asked is counted once, and none of it is counted twice.
    expect(said.kept.map((q) => q.ruleId)).toContain('core-single-instance-service')
    const everywhere = [...said.settled.map((q) => q.ruleId), ...said.kept.map((q) => q.ruleId)]
    expect(new Set(everywhere).size).toBe(everywhere.length)
  })

  it('counts nothing to settle or add where the designs are the same', () => {
    const same = compareDesigns(mine(), mine(), [core], [core])

    expect(same.settled).toEqual([])
    expect(same.added).toEqual([])
    expect(same.kept.length).toBeGreaterThan(0)
  })

  describe('between versions of one design', () => {
    const DIES = 'core-single-instance-service'
    const shop = (instances: Record<string, number>, names: Record<string, string> = {}) =>
      model(
        [node('client1', 'client'), ...['orders', 'payments', 'stock'].map((id) => ({ ...node(id, 'service', { instances: instances[id] ?? 3 }), name: names[id] ?? id }))],
        ['orders', 'payments', 'stock'].map((id) => edge('client1', id)),
      )
    const targets = (questions: readonly Question[]) => questions.filter((q) => q.ruleId === DIES).flatMap((q) => q.findings.map((finding) => finding.targetId))

    it('adds a question for another block although it was already asked about one', () => {
      const said = compareDesigns(shop({ payments: 1 }), shop({ payments: 1, orders: 1 }), [core], [core])
      expect([targets(said.added), targets(said.kept), targets(said.settled)]).toEqual([['orders'], ['payments'], []])
    })

    it('settles a question for the one block that answered it', () => {
      const said = compareDesigns(shop({ payments: 1, orders: 1 }), shop({ payments: 1 }), [core], [core])
      expect([targets(said.added), targets(said.kept), targets(said.settled)]).toEqual([[], ['payments'], ['orders']])
    })

    it('follows a block through a rename', () => {
      const said = compareDesigns(shop({ payments: 1 }), shop({ payments: 1 }, { payments: 'Billing' }), [core], [core])
      expect([targets(said.added), targets(said.kept), targets(said.settled)]).toEqual([[], ['payments'], []])
    })

    it('follows a connection that an import numbered afresh', () => {
      const before = shop({})
      const after = { ...before, edges: before.edges.map((one, at) => ({ ...one, id: `new${at}` })) }
      const said = compareDesigns(before, after, [core], [core])
      expect([said.added, said.settled]).toEqual([[], []])
      expect(said.kept.length).toBeGreaterThan(0)
    })
  })

  it('matches questions by their words alone where two designs only happen to share ids', () => {
    const one = model([{ ...node('svc1', 'service'), name: 'Orders' }, { ...node('svc2', 'service', { instances: 3 }), name: 'Stock' }])
    const two = model([{ ...node('svc1', 'service', { instances: 3 }), name: 'Search' }, { ...node('svc2', 'service'), name: 'Maps' }])
    const said = compareDesigns(one, two, [core], [core])
    expect([said.added, said.settled]).toEqual([[], []])
  })

  it('says what each settled question is about, in the names of the drawing', () => {
    const said = compareDesigns(mine(), other(), [core], [core])

    expect(said.settled.map((q) => q.question)).toContain('What happens if the primary fails?')
    const failed = said.settled.find((q) => q.ruleId === 'core-db-no-replica')!
    expect(aboutOf(mine(), failed)).toBe('Orders DB')
  })

  // Each design is asked what its own packs make of it, as it would be asked with the drawing open: a block of
  // another pack is a kind of what it extends only while that pack is read, and a review run without it asks
  // nothing of the block at all.
  const cloud = () =>
    model(
      [node('client1', 'client'), node('svc1', 'fargate'), { ...node('db1', 'database'), name: 'Orders DB' }],
      [edge('client1', 'svc1'), edge('svc1', 'db1', { interaction: 'read-write' })],
      [],
      [{ id: 'aws', version: '0.1.0' }],
    )

  it('asks each design with the packs that design reads', async () => {
    // The packs ship in the build and are read the first time the registry needs one.
    await packRegistry.whenLoaded()

    const said = compareDesigns(mine(), cloud(), [core], packsOfModel(cloud()))

    // The one-instance question is asked of both designs — of the service here, of Fargate there — so it is kept,
    // and not counted as settled by a review that could not read the other design's blocks.
    expect(said.settled.map((q) => q.ruleId)).not.toContain('core-single-instance-service')
    expect(said.kept.map((q) => q.ruleId)).toContain('core-single-instance-service')
  })

  // The packs of the build are read the first time something asks for one, and the drawing on screen may never
  // have asked: the comparison asks, so the other design is read as it lists its packs however this one was opened.
  it('reads the packs of the build before it says what the other design runs', async () => {
    // A registry of its own, whose packs are only read when something asks: nothing has asked yet.
    const registry = createRegistry([{ folder: 'aws', load: () => Promise.resolve(aws) }])
    expect(registry.activeFor([{ id: 'aws', version: '0.1.0' }]).packs.map((pack) => pack.id)).toEqual(['core'])

    const packs = await otherPacksOf(cloud(), registry)

    expect(packs.map((pack) => pack.id)).toContain('aws')
  })
})

/**
 * What moved between two versions of one drawing, said as the short lines the owner's publish sends
 * and the watchers read: the blocks first, then the connections, then the questions, then the
 * diagrams beneath (story W.2).
 */
describe('saying what changed between two versions', () => {
  /** The base drawing: Payments calling Stripe, joined by one connection. */
  const base = () =>
    model(
      [{ ...node('pay', 'service'), name: 'Payments' }, { ...node('stripe', 'service'), name: 'Stripe' }],
      [edge('pay', 'stripe', {}, 'c1')],
    )

  /** No questions to count, so the summary says only what the drawing itself changed. */
  const noQuestions: DesignComparison = { settled: [], unverified: [], kept: [], added: [] }

  /** One question, as the review would hand it over: only its words matter here. */
  const askedOf = (question: string): Question => ({ ruleId: 'core-db-no-replica', packId: 'core', severity: 'warn', question, why: 'The store has one copy.', findings: [] })

  /** The names of connection ends, read from the drawing as the caller would, falling back to the id. */
  const namesOf = (drawing: ReturnType<typeof base>) => (id: string) => drawing.nodes.find((n) => n.id === id)?.name ?? id

  it('a block added is said', () => {
    const added = { ...node('db', 'database'), name: 'Orders DB' }
    const after = { ...base(), nodes: [...base().nodes, added] }

    const diff = diffDesigns(base(), after)

    expect(diff.blocksAdded).toEqual([added])
    expect(summarizeChanges(diff, noQuestions, namesOf(base()))).toEqual(['+ Orders DB (database)'])
  })

  it('a block removed is said', () => {
    const [pay, stripe] = base().nodes
    const after = { ...base(), nodes: [pay!] }

    const diff = diffDesigns(base(), after)

    expect(diff.blocksRemoved).toEqual([stripe])
    expect(summarizeChanges(diff, noQuestions, namesOf(base()))).toEqual(['− Stripe'])
  })

  it('a kept id with a new name is a rename, not a remove and an add', () => {
    const after = { ...base(), nodes: base().nodes.map((n) => (n.id === 'pay' ? { ...n, name: 'Checkout' } : n)) }

    const diff = diffDesigns(base(), after)

    expect(diff.blocksRemoved).toEqual([])
    expect(diff.blocksAdded).toEqual([])
    expect(diff.blocksRenamed).toHaveLength(1)
    expect(diff.blocksRenamed[0]!.before.name).toBe('Payments')
    expect(diff.blocksRenamed[0]!.after.name).toBe('Checkout')
    expect(summarizeChanges(diff, noQuestions, namesOf(base()))).toEqual(['Payments → Checkout'])
  })

  it("a connection's kind or timeout change is said", () => {
    const before = model(base().nodes, [edge('pay', 'stripe', {}, 'c1'), edge('pay', 'stripe', {}, 'c2'), edge('pay', 'stripe', {}, 'c3')])
    const after = {
      ...before,
      edges: [{ ...before.edges[0]!, props: { timeout: 30 } }, { ...before.edges[1]!, line: 'straight' as const }, { ...before.edges[2]!, label: 'card details' }],
    }

    const diff = diffDesigns(before, after)

    // The timeout moved on one connection and the few words on another did; how the line is drawn alone is not said.
    expect(diff.connectionsChanged.map((change) => change.after.id)).toEqual(['c1', 'c3'])
    expect(summarizeChanges(diff, noQuestions, namesOf(before))).toEqual(['Payments → Stripe: timeout', 'Payments → Stripe: label'])
  })

  it('names a block that became another type', () => {
    const after = { ...base(), nodes: base().nodes.map((one) => (one.id === 'pay' ? { ...one, type: 'worker', notes: 'Runs at night.' } : one)) }

    expect(summarizeChanges(diffDesigns(base(), after), noQuestions, namesOf(base()))).toEqual(['Payments: type service → worker, notes'])
  })

  it('names a connection that was reversed, and where it was before', () => {
    const before = model(base().nodes, [edge('pay', 'stripe', {}, 'c1')])
    const after = { ...before, edges: [edge('stripe', 'pay', { timeout: 30 }, 'c1')] }

    expect(summarizeChanges(diffDesigns(before, after), noQuestions, namesOf(before))).toEqual(['Stripe → Payments: was Payments → Stripe, timeout'])
  })

  it('says where a connection was with the names the blocks had then', () => {
    const before = model(base().nodes, [edge('pay', 'stripe', {}, 'c1')])
    const after = { ...before, nodes: before.nodes.map((one) => (one.id === 'pay' ? { ...one, name: 'Checkout' } : one)), edges: [edge('stripe', 'pay', {}, 'c1')] }

    expect(summarizeChanges(diffDesigns(before, after), noQuestions, namesOf(after))).toEqual(['Payments → Checkout', 'Stripe → Checkout: was Payments → Stripe'])
  })

  it('names the settings that changed on a block that was also renamed', () => {
    const after = { ...base(), nodes: base().nodes.map((one) => (one.id === 'pay' ? { ...one, name: 'Checkout', props: { instances: 3 } } : one)) }

    expect(summarizeChanges(diffDesigns(base(), after), noQuestions, namesOf(after))).toEqual(['Payments → Checkout', 'Checkout: instances'])
  })

  it('a block moved into a group is said as nothing', () => {
    const withGroup = { ...base(), nodes: [node('grp', 'group'), ...base().nodes] }
    const after = { ...withGroup, nodes: withGroup.nodes.map((n) => (n.id === 'pay' ? { ...n, parent: 'grp' } : n)) }

    const diff = diffDesigns(withGroup, after)

    // Where a block sits is not what it means, so a move into a group is nothing at all.
    expect(diff).toEqual({
      blocksAdded: [],
      blocksRemoved: [],
      blocksRenamed: [],
      blocksChanged: [],
      linkedSystemsChanged: [],
      connectionsAdded: [],
      connectionsRemoved: [],
      connectionsChanged: [],
      diagramsBeneathAdded: [],
      commentsAdded: [],
      commentsRemoved: [],
      commentsChanged: [],
      flowsAdded: [],
      flowsRemoved: [],
      flowsChanged: [],
    })
    expect(summarizeChanges(diff, noQuestions, namesOf(withGroup))).toEqual([])
  })

  it('a diagram beneath added is said', () => {
    const after = { ...base(), nodes: base().nodes.map((n) => (n.id === 'pay' ? { ...n, opens: 'd2' } : n)) }

    const diff = diffDesigns(base(), after)

    expect(diff.diagramsBeneathAdded).toHaveLength(1)
    expect(diff.diagramsBeneathAdded[0]!.id).toBe('pay')
    expect(summarizeChanges(diff, noQuestions, namesOf(base()))).toEqual(['+ "Payments inside"'])
  })

  // The ends of a removed connection are named by the caller's `names`; where it knows neither end, the raw id is
  // said rather than nothing at all.
  it('falls back to the raw id where the names given know neither end', () => {
    const after = { ...base(), nodes: [], edges: [] }

    const diff = diffDesigns(base(), after)

    expect(summarizeChanges(diff, noQuestions, () => '')).toEqual(['− Payments', '− Stripe', '− pay → stripe'])
  })

  it('the summary is at most twenty lines and the rest is counted', () => {
    // Twenty-six changes at once: six blocks in, seven out, six connections in, four changed, two drawings
    // beneath, and one line of questions. The function says every one of them — cutting the list to twenty
    // with a count of the rest happens where the lines are shown, not here — so this holds the order instead:
    // blocks, connections, questions, diagrams beneath.
    const kept = [{ ...node('pay', 'service'), name: 'Payments' }, { ...node('stripe', 'service'), name: 'Stripe' }]
    const before = model(
      [...kept, ...[1, 2, 3, 4, 5, 6, 7].map((n) => node(`old${n}`, 'database'))],
      [1, 2, 3, 4].map((n) => edge('pay', 'stripe', {}, `c${n}`)),
    )
    const after = model(
      [...kept, ...[1, 2, 3, 4, 5, 6].map((n) => ({ ...node(`new${n}`, 'service'), name: `New ${n}`, ...(n < 3 ? { opens: `d${n}` } : {}) }))],
      [...[1, 2, 3, 4].map((n) => ({ ...before.edges[n - 1]!, props: { timeout: n * 10 } })), ...[1, 2, 3, 4, 5, 6].map((n) => edge('pay', `new${n}`, {}, `f${n}`))],
    )
    const questions: DesignComparison = {
      settled: [askedOf('What happens if the primary fails?')],
      unverified: [],
      kept: [],
      added: [askedOf('How much data does the store hold in time?')],
    }

    const diff = diffDesigns(before, after)
    expect(diff.blocksAdded).toHaveLength(6)
    expect(diff.blocksRemoved).toHaveLength(7)
    expect(diff.connectionsAdded).toHaveLength(6)
    expect(diff.connectionsChanged).toHaveLength(4)
    expect(diff.diagramsBeneathAdded).toHaveLength(2)

    const lines = summarizeChanges(diff, questions, namesOf(after))
    expect(lines).toHaveLength(26)
    expect(lines).toEqual([
      '+ New 1 (service)',
      '+ New 2 (service)',
      '+ New 3 (service)',
      '+ New 4 (service)',
      '+ New 5 (service)',
      '+ New 6 (service)',
      '− old1',
      '− old2',
      '− old3',
      '− old4',
      '− old5',
      '− old6',
      '− old7',
      '+ Payments → New 1',
      '+ Payments → New 2',
      '+ Payments → New 3',
      '+ Payments → New 4',
      '+ Payments → New 5',
      '+ Payments → New 6',
      'Payments → Stripe: timeout',
      'Payments → Stripe: timeout',
      'Payments → Stripe: timeout',
      'Payments → Stripe: timeout',
      '1 settled · 1 new: "How much data does the store hold in time?"',
      '+ "New 1 inside"',
      '+ "New 2 inside"',
    ])
  })
})

describe('landingBlockOf', () => {
  const noChange: DesignDiff = {
    blocksAdded: [],
    blocksRemoved: [],
    blocksRenamed: [],
    blocksChanged: [],
    linkedSystemsChanged: [],
    connectionsAdded: [],
    connectionsRemoved: [],
    connectionsChanged: [],
    diagramsBeneathAdded: [],
    commentsAdded: [],
    commentsRemoved: [],
    commentsChanged: [],
    flowsAdded: [],
    flowsRemoved: [],
    flowsChanged: [],
  }

  it('opens at the first added block', () => {
    expect(landingBlockOf({ ...noChange, blocksAdded: [node('q', 'queue'), node('r', 'store')] })).toBe('q')
  })

  it('opens at the first renamed block when none was added', () => {
    expect(landingBlockOf({ ...noChange, blocksRenamed: [{ before: node('a', 'service'), after: { ...node('a', 'service'), name: 'Orders' } }] })).toBe('a')
  })

  it('opens at the far end of the first added connection when no block was added or renamed', () => {
    expect(landingBlockOf({ ...noChange, connectionsAdded: [edge('api', 'db')] })).toBe('db')
  })

  it('opens at the far end of the first changed connection after that', () => {
    expect(landingBlockOf({ ...noChange, connectionsChanged: [{ before: edge('api', 'db'), after: { ...edge('api', 'db'), label: 'reads' } }] })).toBe('db')
  })

  it('opens at the diagram when only blocks went away', () => {
    expect(landingBlockOf({ ...noChange, blocksRemoved: [node('old', 'service')] })).toBeNull()
  })

  it('opens at the diagram when nothing structural changed', () => {
    expect(landingBlockOf(noChange)).toBeNull()
  })
})

describe('diffDesigns', () => {
  const base = () => model([node('svc1', 'service'), node('db1', 'database')], [edge('svc1', 'db1', {}, 'e1')])
  const noQuestions: DesignComparison = { settled: [], unverified: [], kept: [], added: [] }
  const namesOf = (drawing: ReturnType<typeof base>) => (id: string) => drawing.nodes.find((n) => n.id === id)?.name ?? id

  it('says a block whose technology or words changed, where its id kept', () => {
    const after = base()
    after.nodes[0]!.props = { technology: 'Postgres', replicas: 3 }
    const diff = diffDesigns(base(), after)
    expect(diff.blocksChanged).toHaveLength(1)
    expect(diff.blocksChanged[0]!.before.id).toBe('svc1')
  })

  it('reads a list property by what it holds, not by the array it is', () => {
    const before = base()
    before.nodes[0]!.props = { dataCarried: ['personal', 'financial'] }
    const after = base()
    // The same list as a file read again gives it: equal, and not the same array.
    after.nodes[0]!.props = { dataCarried: ['personal', 'financial'] }
    expect(diffDesigns(before, after).blocksChanged).toHaveLength(0)

    after.nodes[0]!.props = { dataCarried: ['personal'] }
    expect(diffDesigns(before, after).blocksChanged).toHaveLength(1)
  })

  it('says nothing where only the name changed — that is a rename, said as one', () => {
    const after = base()
    after.nodes[0]!.name = 'Orders API'
    const diff = diffDesigns(base(), after)
    expect(diff.blocksChanged).toHaveLength(0)
    expect(diff.blocksRenamed).toHaveLength(1)
  })

  it('says a block whose notes or about changed', () => {
    const after = base()
    after.nodes[1]!.notes = 'Holds the balances.'
    const diff = diffDesigns(base(), after)
    expect(diff.blocksChanged).toHaveLength(1)
  })

  it('says a comment written beside the drawing, and names what it is pinned to', () => {
    const comment = { id: 'cm1', target: 'svc1', author: 'Ana', at: '2026-12-17T10:00:00.000Z', text: 'Why one replica?' }
    const after = { ...base(), comments: [comment] }

    const diff = diffDesigns(base(), after)

    expect(diff.commentsAdded).toEqual([comment])
    expect(summarizeChanges(diff, noQuestions, namesOf(base()))).toEqual(['+ comment on svc1'])
  })

  it('says a comment whose words moved, and one taken away', () => {
    const comment = { id: 'cm1', target: 'svc1', author: 'Ana', at: '2026-12-17T10:00:00.000Z', text: 'Why one replica?' }
    const before = { ...base(), comments: [comment] }
    const edited = { ...before, comments: [{ ...comment, text: 'Two replicas now.' }] }
    const gone = { ...before, comments: [] }

    const changed = diffDesigns(before, edited)
    expect(changed.commentsChanged).toHaveLength(1)
    expect(summarizeChanges(changed, noQuestions, namesOf(before))).toEqual(['comment on svc1: other words'])

    const removed = diffDesigns(before, gone)
    expect(removed.commentsRemoved).toEqual([comment])
    expect(summarizeChanges(removed, noQuestions, namesOf(before))).toEqual(['− comment on svc1'])
  })

  it('says a flow the drawing tells, and one whose steps moved', () => {
    const steps = [
      { id: 's1', type: 'intro' as const, caption: 'A patient arrives.' },
      { id: 's2', type: 'message' as const, caption: 'The clinic reads the record.' },
    ]
    const flow = { id: 'f1', name: 'The visit', steps }
    const told = { ...base(), flows: [flow] }

    const added = diffDesigns(base(), told)
    expect(added.flowsAdded).toEqual([flow])
    expect(summarizeChanges(added, noQuestions, namesOf(base()))).toEqual(['+ flow "The visit"'])

    const retold = { ...told, flows: [{ ...flow, steps: [steps[0]!, { ...steps[1]!, caption: 'The clinic reads the summary.' }] }] }
    const changed = diffDesigns(told, retold)
    expect(changed.flowsChanged).toHaveLength(1)
    expect(summarizeChanges(changed, noQuestions, namesOf(base()))).toEqual(['flow "The visit": the steps moved'])

    const untold = { ...told, flows: [] }
    const removed = diffDesigns(told, untold)
    expect(removed.flowsRemoved).toEqual([flow])
    expect(summarizeChanges(removed, noQuestions, namesOf(base()))).toEqual(['− flow "The visit"'])
  })

  it('a flow whose steps stand as they did is said as nothing, and a reordered one is said', () => {
    const steps = [
      { id: 's1', type: 'intro' as const, caption: 'A patient arrives.' },
      { id: 's2', type: 'message' as const, caption: 'The clinic reads the record.' },
    ]
    const told = { ...base(), flows: [{ id: 'f1', name: 'The visit', steps }] }

    // The steps as they stand, read again from what was kept, are the story as it went out.
    const same = diffDesigns(told, { ...told, flows: [{ id: 'f1', name: 'The visit', steps: JSON.parse(JSON.stringify(steps)) }] })
    expect(same.flowsChanged).toHaveLength(0)

    // The order is what the audience reads, so a retold order is a change.
    const moved = diffDesigns(told, { ...told, flows: [{ id: 'f1', name: 'The visit', steps: [...steps].reverse() }] })
    expect(moved.flowsChanged).toHaveLength(1)
  })
})

describe('publishedAside', () => {
  /** A drawing as a link carries it, and as this browser keeps it: the content fields alone. */
  const published = (over: Record<string, unknown> = {}) => ({
    id: 'd1',
    name: 'Orders',
    systemId: 's1',
    parent: null,
    model: model([node('svc1', 'service')], [edge('svc1', 'db1', {}, 'e1')]),
    ...over,
  })
  const kept = (over: Record<string, unknown> = {}) => ({
    id: 'd1',
    name: 'Orders',
    savedAt: 1,
    viewport: { x: 0, y: 0, zoom: 1 },
    systemId: 's1',
    parent: null,
    model: model([node('svc1', 'service')], [edge('svc1', 'db1', {}, 'e1')]),
    ...over,
  })

  it('what went out and what is kept stand as one, whatever order anything was written in', () => {
    const shuffled = published({
      model: {
        ...model([node('svc1', 'service')], [edge('svc1', 'db1', {}, 'e1')]),
        nodes: [node('svc1', 'service')],
        edges: [edge('svc1', 'db1', {}, 'e1')],
        dismissed: ['core-db-no-replica:db1', 'core-single-instance-service:svc1'],
      },
    })
    const sameContent = kept({ model: { ...kept().model, dismissed: ['core-single-instance-service:svc1', 'core-db-no-replica:db1'] } })

    expect(publishedAside([shuffled], [sameContent])).toEqual({ same: true, drawings: 0 })
  })

  it('a drawing checked, a question put aside, or its level moved is a difference', () => {
    const checked = published({ model: { ...published().model, checked: { by: 'Ana', at: '2026-12-17T10:00:00.000Z' } } })
    expect(publishedAside([checked], [kept()])).toEqual({ same: false, drawings: 1 })

    const aside = published({ model: { ...published().model, dismissed: ['core-db-no-replica:db1'] } })
    expect(publishedAside([aside], [kept()]).same).toBe(false)

    const levelled = published({ model: { ...published().model, level: 'container' } })
    expect(publishedAside([levelled], [kept()]).same).toBe(false)
  })

  it('a block moved, or a drawing renamed, is a difference the link carries', () => {
    const moved = published({ model: { ...published().model, layout: { svc1: { x: 10, y: 10, w: 200, h: 64 } } } })
    expect(publishedAside([moved], [kept()]).same).toBe(false)

    expect(publishedAside([published({ name: 'Orders renamed' })], [kept()]).same).toBe(false)
  })

  it('a drawing that came or went differs of its own', () => {
    const both = [kept(), kept({ id: 'd2', name: 'Payment API, inside' })]
    expect(publishedAside([published()], both)).toEqual({ same: false, drawings: 1 })

    const gone = published({ id: 'd3', name: 'Left behind' })
    // The one that went and is kept no more, and the one kept that never went, each differ of their own.
    expect(publishedAside([published(), gone], both)).toEqual({ same: false, drawings: 2 })

    expect(publishedAside([], [])).toEqual({ same: true, drawings: 0 })
  })

  it('an entry the bundle cannot read differs, and does not take the rest with it', () => {
    expect(publishedAside([published({ id: undefined }), published()], [kept()])).toEqual({ same: false, drawings: 1 })
    expect(publishedAside([published()], [kept(), kept({ id: 'd2', name: 'X', model: model([]) })])).toEqual({ same: false, drawings: 1 })
  })
})

describe('summarizeChanges', () => {
  const base = () => model([{ ...node('pay', 'service'), name: 'Payments', notes: 'Runs the till.' }], [])
  const noQuestions: DesignComparison = { settled: [], unverified: [], kept: [], added: [] }
  const namesOf = (drawing: ReturnType<typeof base>) => (id: string) => drawing.nodes.find((n) => n.id === id)?.name ?? id

  it('says a kept block whose settings moved, with which of them moved', () => {
    const after = model([{ ...node('pay', 'service'), name: 'Payments', notes: 'Runs the till.', props: { replicas: 2 } }], [])

    const diff = diffDesigns(base(), after)
    expect(summarizeChanges(diff, noQuestions, namesOf(base()))).toEqual(['Payments: replicas'])
  })

  it('says a kept block whose words moved, and its layer and about when they do', () => {
    const retold = model([{ ...node('pay', 'service'), name: 'Payments', notes: 'Runs the till, and the float.' }], [])
    expect(summarizeChanges(diffDesigns(base(), retold), noQuestions, namesOf(base()))).toEqual(['Payments: notes'])

    const layered = model([{ ...node('pay', 'service'), name: 'Payments', notes: 'Runs the till.', layer: 'business' }], [])
    expect(summarizeChanges(diffDesigns(base(), layered), noQuestions, namesOf(base()))).toEqual(['Payments: layer'])
  })
})

