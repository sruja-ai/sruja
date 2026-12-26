import { describe, expect, it } from 'vitest'
import type { Finding, Severity } from '../rules/types.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { routesOf } from './routing.ts'
import { selectionAnnouncement, toFlowEdges, toFlowNodes } from './toFlow.ts'

const diagram = model([node('svc', 'service'), node('db', 'database', { replicas: 1 })], [edge('svc', 'db', { call: 'async' })])
diagram.layout.db = { x: 320, y: 140, w: 160, h: 80 }

const question = (targetId: string, severity: Severity): Finding => ({
  ruleId: 'some-rule',
  packId: 'core',
  severity,
  targetId,
  question: 'Why?',
  why: 'Because.',
})

describe('toFlowNodes', () => {
  it('puts each block where its layout says, at its size', () => {
    expect(toFlowNodes(diagram, new Set())).toEqual([
      { id: 'svc', type: 'block', position: { x: 0, y: 0 }, width: 200, height: 64, measured: { width: 200, height: 64 }, style: { width: 200, height: 64 }, selected: false, draggable: undefined, ariaLabel: 'svc, Service, block, not selected', data: { questions: null } },
      { id: 'db', type: 'block', position: { x: 320, y: 140 }, width: 160, height: 80, measured: { width: 160, height: 80 }, style: { width: 160, height: 80 }, selected: false, draggable: undefined, ariaLabel: 'db, Database, block, not selected', data: { questions: null } },
    ])
  })

  it('gives the size as measured, for a group as well as a block, so one drawn again stays measured', () => {
    // React Flow forgets what it measured of a block whenever it is drawn again unless the block brings a size.
    // Until it is measured anew the block's connections are left off the canvas.
    const [svc, zone] = toFlowNodes(model([node('svc', 'service'), node('zone', 'group')]), new Set(['svc']), [], { lit: new Set(['zone']) })

    expect(svc?.measured).toEqual({ width: 200, height: 64 })
    expect(zone?.measured).toEqual({ width: 200, height: 64 })
    expect(toFlowNodes(diagram, new Set(), [], { dimmed: new Set(['svc']) })[0]?.measured).toEqual({ width: 200, height: 64 })
  })

  it('draws a group behind everything, a group inside it behind that, and puts each block relative to its group', () => {
    const zoned = model([
      node('zone', 'group', { kind: 'zone' }),
      { ...node('db', 'database'), parent: 'zone' },
      { ...node('inner', 'group'), parent: 'zone' },
      { ...node('svc', 'service'), parent: 'inner' },
    ])

    const nodes = toFlowNodes(zoned, new Set(['zone']))

    expect(nodes.map((n) => [n.id, n.type, n.zIndex, n.parentId, n.position])).toEqual([
      ['zone', 'group', -1, undefined, { x: 0, y: 0 }],
      ['db', 'block', undefined, 'zone', { x: 240, y: 0 }],
      ['inner', 'group', -2, 'zone', { x: 480, y: 0 }],
      ['svc', 'block', undefined, 'inner', { x: 720, y: 0 }],
    ])
    expect(nodes[0]).toMatchObject({ selected: true, width: 200, height: 64, data: {} })
  })

  it('lists a group before what is inside it, whatever order the model has them in', () => {
    const [zone, db, svc] = model([node('zone', 'group'), node('db', 'database'), node('svc', 'service')]).nodes
    const inside = { ...db!, parent: 'zone' }

    // The block that was listed first without its group waits just behind the group.
    expect(toFlowNodes({ ...model([svc!, inside, zone!]), layout: {} }, new Set()).map((n) => n.id)).toEqual(['svc', 'zone', 'db'])
    expect(toFlowNodes({ ...model([inside, svc!, zone!]), layout: {} }, new Set()).map((n) => n.id)).toEqual(['svc', 'zone', 'db'])
  })

  it('marks what is outside a highlighted layer, so it can be dimmed', () => {
    const nodes = toFlowNodes(diagram, new Set(), [], { dimmed: new Set(['svc']) })

    expect(nodes.map((n) => n.className)).toEqual(['is-dimmed', undefined])
    expect(toFlowEdges(diagram, new Set(), { dimmed: new Set(['svc->db']) })[0]?.className).toBe('is-dimmed')
  })

  it('marks what sits on top of something else, together with the dimming', () => {
    const marks = toFlowNodes(diagram, new Set(), [], { dimmed: new Set(['db']), overlapping: new Set(['svc']) })

    expect(marks.map((n) => n.className)).toEqual(['is-overlapping', 'is-dimmed'])
    expect(toFlowNodes(diagram, new Set())[0]?.className).toBeUndefined()
  })

  it('does not let a locked block be dragged', () => {
    const locked = model([{ ...node('db', 'database'), locked: true }])
    expect(toFlowNodes(locked, new Set()).map((n) => n.draggable)).toEqual([false])
  })

  it('marks the selected blocks', () => {
    expect(toFlowNodes(diagram, new Set(['db'])).map((n) => [n.id, n.selected])).toEqual([
      ['svc', false],
      ['db', true],
    ])
  })

  it('counts the open questions on each block, with the most severe of them', () => {
    const findings = [question('db', 'high'), question('db', 'warn'), question('svc->db', 'high'), question('db', 'info')]

    expect(toFlowNodes(diagram, new Set(), findings).map((n) => n.data.questions)).toEqual([null, { count: 3, severity: 'high' }])
    // What the canvas says of a block includes it, so it is had without seeing the badge.
    expect(toFlowNodes(diagram, new Set(), findings).map((n) => n.ariaLabel)).toEqual(['svc, Service, block, not selected', 'db, Database, block, 3 open questions, not selected'])
  })

  it('marks questions as blocking only when an invariant finding is present, preserving severity', () => {
    const findings: Finding[] = [
      { ...question('svc', 'high'), kind: 'advisory' },
      { ...question('db', 'high'), kind: 'advisory' },
      { ...question('db', 'warn'), kind: 'invariant' },
      { ...question('svc->db', 'high'), kind: 'advisory' },
    ]
    const nodes = toFlowNodes(diagram, new Set(), findings)
    expect(nodes[0]?.data.questions).toEqual({ count: 1, severity: 'high' })
    expect(nodes[1]?.data.questions).toEqual({ count: 2, severity: 'high', blocking: true })
    expect(toFlowEdges(diagram, new Set(), {}, undefined, findings)[0]?.data?.questions).toEqual({ count: 1, severity: 'high' })

    const blockingEdges = toFlowEdges(diagram, new Set(), {}, undefined, [{ ...question('svc->db', 'high'), kind: 'invariant' }])
    expect(blockingEdges[0]?.data?.questions).toEqual({ count: 1, severity: 'high', blocking: true })
  })

  it('gives a block with no saved position the default size at the origin', () => {
    const unsaved = model([node('new', 'service')])
    delete unsaved.layout.new

    expect(toFlowNodes(unsaved, new Set())[0]).toMatchObject({ position: { x: 0, y: 0 }, measured: { width: 200, height: 64 }, style: { width: 200, height: 64 } })
  })
})

describe('toFlowEdges', () => {
  // The service sits at (0, 0) and the database lower and to the right, so the line leaves the service near its lower
  // corner, runs out of it, turns down, and comes into the database near its upper corner.
  const route = {
    d: 'M200 52L246 52Q260 52 260 66L260 138Q260 152 274 152L320 152',
    points: [
      { x: 200, y: 52 },
      { x: 260, y: 52 },
      { x: 260, y: 152 },
      { x: 320, y: 152 },
    ],
    label: null,
    lines: [],
    whole: true,
    badge: null,
  }
  const plain = { line: 'smooth', label: '', derived: true, route }

  it('draws each connection from its block to its block', () => {
    const arrow = { type: 'arrowclosed', width: 16, height: 16 }

    expect(toFlowEdges(diagram, new Set(['svc->db']))).toEqual([
      {
        id: 'svc->db',
        type: 'flow',
        source: 'svc',
        target: 'db',
        selected: true,
        markerEnd: { ...arrow, color: 'var(--accent)' },
        ariaLabel: 'Connection: svc sends messages to db, selected',
        data: { call: 'async', ...plain, questions: null },
      },
    ])
    expect(toFlowEdges(diagram, new Set())[0]?.markerEnd).toEqual({ ...arrow, color: 'var(--link-arrow)' })
  })

  it('counts the open questions about each connection, with the most severe of them, as it does for a block', () => {
    // Most severe first, as the store keeps them.
    const findings = [question('svc->db', 'high'), question('svc->db', 'warn'), question('db', 'info')]

    expect(toFlowEdges(diagram, new Set(), {}, undefined, findings)[0]?.data?.questions).toEqual({ count: 2, severity: 'high' })
    // What the canvas says of a connection includes it, so it is had without seeing the badge.
    expect(toFlowEdges(diagram, new Set(), {}, undefined, findings)[0]?.ariaLabel).toBe('Connection: svc sends messages to db, 2 open questions, not selected')
    // One question reads as one.
    expect(toFlowEdges(diagram, new Set(), {}, undefined, [question('svc->db', 'warn')])[0]?.ariaLabel).toBe('Connection: svc sends messages to db, 1 open question, not selected')
  })

  it('gives the badge of those questions a place on the line, where the lines were worked out for them', () => {
    const findings = [question('svc->db', 'high')]

    expect(toFlowEdges(diagram, new Set(), {}, undefined, findings)[0]?.data?.route?.badge).toBeNull()
    expect(toFlowEdges(diagram, new Set(), {}, routesOf(diagram, new Set(['svc->db'])), findings)[0]?.data?.route?.badge).not.toBeNull()
  })

  it('reads a connection that says nothing as a synchronous call', () => {
    expect(toFlowEdges(model([], [edge('a', 'b')]), new Set())[0]?.data?.call).toBe('sync')
  })

  it('carries how a connection is drawn, and its label', () => {
    const styled = model([node('a', 'service'), node('b', 'database')], [{ ...edge('a', 'b'), line: 'angled', label: 'orders' }])

    expect(toFlowEdges(styled, new Set())[0]?.data).toEqual({ call: 'sync', line: 'angled', label: 'orders', derived: false, questions: null, route: routesOf(styled).get('a->b') })
  })

  it('puts on the line what a connection says it does, when it has no label of its own', () => {
    const reading = model([node('a', 'service'), node('b', 'database')], [edge('a', 'b', { interaction: 'reads', protocol: 'sql' })])

    expect(toFlowEdges(reading, new Set())[0]?.data).toMatchObject({ call: 'sync', label: 'SQL · reads', derived: true })
    expect(toFlowEdges(reading, new Set())[0]?.ariaLabel).toBe('Connection: a reads from b over SQL, not selected')
    // One that sends does not wait, so it is drawn dashed.
    const sending = model([node('a', 'service'), node('b', 'queue')], [edge('a', 'b', { interaction: 'sends' })])
    expect(toFlowEdges(sending, new Set())[0]?.data).toMatchObject({ call: 'async', label: 'sends', derived: true })
  })

  it('carries the line each connection is drawn along, worked out from where the blocks sit', () => {
    // Three blocks in a row. The first is joined to the second both ways, and to the third once, so the right edge of the
    // first has three connections to take: they are spread over it, from corner to corner. The line to the third would run
    // through the second, so it goes over it instead, from top to top.
    const busy = model(
      [node('a', 'service'), node('b', 'database'), node('c', 'cache')],
      [edge('a', 'b', {}, 'one'), edge('b', 'a', {}, 'two'), edge('a', 'c', {}, 'three')],
    )

    expect(toFlowEdges(busy, new Set()).map((link) => link.data?.route?.d)).toEqual(['M200 12L240 20', 'M240 44L200 32', 'M188 0L188 -14Q188 -28 202 -28L478 -28Q492 -28 492 -14L492 0'])
    expect(toFlowEdges(model([], [edge('a', 'gone')]), new Set())[0]?.data?.route).toBeNull()
  })

  it('takes the lines worked out already, so that they are not worked out again', () => {
    expect(toFlowEdges(diagram, new Set(), {}, new Map())[0]?.data?.route).toBeNull()
  })
})

describe('a note on the canvas', () => {
  it('is drawn as a note, the third kind of thing, carrying no question', () => {
    const [drawn] = toFlowNodes(model([{ ...node('n', 'note'), name: 'Who owns this?' }]), new Set(['n']))

    expect(drawn).toMatchObject({ id: 'n', type: 'note', selected: true, data: {} })
  })

  it('is in the way of the words on a connection, as a block is', () => {
    // Two blocks with a long line between them, so that the words have somewhere else to go.
    const base = model([node('a', 'service'), node('b', 'database')], [edge('a', 'b', { protocol: 'http' }, 'ab')])
    base.layout['b'] = { x: 600, y: 0, w: 200, h: 64 }
    const where = toFlowEdges(base, new Set())[0]?.data?.route?.label
    expect(where).not.toBeNull()

    // A note laid over the place the words were given makes them go elsewhere.
    const over = { ...base, nodes: [...base.nodes, { ...node('n', 'note'), name: 'About these' }], layout: { ...base.layout, n: { x: where!.x - 10, y: where!.y - 10, w: where!.w + 20, h: where!.h + 20 } } }

    expect(toFlowEdges(over, new Set())[0]?.data?.route?.label).not.toEqual(where)
  })

  it('says its words to screen readers, and no more than a sentence of them', () => {
    const long = 'A decision to take before the review: who owns the replays when a stream stops, and who pays for them.'
    const said = (name: string) => toFlowNodes(model([{ ...node('n', 'note'), name }]), new Set())[0]?.ariaLabel

    expect(said(`${long}\nAsk on Tuesday.`)).toBe(`${long.slice(0, 80).trimEnd()}…, note, not selected`)
    expect(said('Who owns this?')).toBe('Who owns this?, note, not selected')
    expect(said('')).toBe('empty, note, not selected')
  })
})

describe('selection announcements', () => {
  it('announces a single target by name and a larger selection by count', () => {
    const blocks = toFlowNodes(diagram, new Set(['db']))
    const connections = toFlowEdges(diagram, new Set(['svc->db']))
    expect(selectionAnnouncement(blocks, [])).toBe('db, Database, block, selected')
    expect(selectionAnnouncement([], connections)).toBe('Connection: svc sends messages to db, selected')
    expect(selectionAnnouncement(blocks, connections)).toBe('2 items selected')
    expect(selectionAnnouncement(toFlowNodes(diagram, new Set()), [])).toBe('Nothing selected')
  })
})

describe('the marks of a comparison', () => {
  it('says the difference in the class and the accessible name of a block and a connection', () => {
    const [svc, db] = toFlowNodes(diagram, new Set(), [], { differing: new Map([['svc', 'only-here'], ['db', 'changed']]) })
    expect([svc?.className, svc?.ariaLabel]).toEqual(['is-only-here', 'svc, Service, block, only in this design, not selected'])
    expect([db?.className, db?.ariaLabel]).toEqual(['is-changed', 'db, Database, block, set differently in the other design, not selected'])

    const [link] = toFlowEdges(diagram, new Set(), { differing: new Map([['svc->db', 'only-here']]) })
    expect(link?.className).toBe('is-only-here')
    expect(link?.data?.difference).toBe('only-here')
    expect(link?.ariaLabel).toContain(', only in this design, not selected')
  })
})
