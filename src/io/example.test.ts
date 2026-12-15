import { describe, expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { manifest as healthcare } from '../packs/healthcareIndia/manifest.ts'
import { coreFindings } from '../testing/fixtures.ts'
import { flowsOf, stepsOf } from '../model/flows.ts'
import { blockLines } from '../model/blockText.ts'
import { blockSummary } from '../model/summary.ts'
import { playableOf } from '../state/playback.ts'
import { traceOf } from '../model/playback.ts'
import { wordsOf } from '../model/connections.ts'
import { exampleModel, ordersBundle } from './example.ts'

describe('exampleModel', () => {
  it('is a small system that raises a few different questions, without raising all of them', () => {
    const example = exampleModel([core])

    expect(example.nodes.map((n) => [n.id, n.name])).toEqual([
      ['lb1', 'Load balancer'],
      ['svc1', 'Orders API'],
      ['db1', 'Orders DB'],
      ['cache1', 'Orders cache'],
      ['queue1', 'Order events'],
      ['svc2', 'Notification service'],
      ['ext1', 'Email provider'],
    ])
    expect(example.edges).toHaveLength(6)

    // Nine questions from eight of core's rules. Not asked: what has an answer in this design. The cache expires and runs in
    // three copies, backups are taken, and the notification service runs in two. The read-traffic question is asked gently,
    // as something to check, because the cache is beside the service that reads the database. So is the one about the write
    // and the event disagreeing, at Info, because the Orders API writes the database and then sends to the queue.
    const asked = coreFindings(example)
    expect(asked).toHaveLength(9)
    expect([...new Set(asked.map((f) => f.ruleId))].sort()).toEqual([
      'core-db-no-cache',
      'core-db-no-replica',
      'core-dual-write',
      'core-no-timeout',
      'core-queue-no-dead-letter',
      'core-retry-not-idempotent',
      'core-retry-without-breaker',
      'core-single-instance-service',
    ])
  })

  it('shows both strengths of the timeout question: firm for a call with no timeout on purpose, and gentle for one with none chosen yet', () => {
    const timeouts = coreFindings(exampleModel([core])).filter((f) => f.ruleId === 'core-no-timeout')

    // e2 is the save to the database; e6 the call to the email provider. What the load balancer hands over is not asked about.
    expect(timeouts.map((f) => [f.targetId, f.severity])).toEqual([['e6', 'high'], ['e2', 'warn']])
  })

  it('says what each of its connections does, on the line, where nobody has written a label', () => {
    // e1 is what the load balancer hands over: a plain call, which says nothing.
    expect(exampleModel([core]).edges.map((edge) => [edge.id, wordsOf(edge)])).toEqual([
      ['e1', ''],
      ['e2', 'reads and writes'],
      ['e3', 'reads'],
      ['e4', 'sends'],
      ['e5', 'takes'],
      ['e6', 'HTTP'],
    ])
  })

  it('keeps on the packs that are on, because an example is a diagram to start from, not a change of subject', () => {
    expect(exampleModel([core, healthcare]).packs).toEqual([
      { id: 'core', version: '1.0.0' },
      { id: 'healthcare-india', version: '0.1.0' },
    ])
    expect(exampleModel([core]).packs).toEqual([{ id: 'core', version: '1.0.0' }])
    // A diagram drawn before core was listed still lists it afterwards.
    expect(exampleModel([{ ...core, id: 'other' } as typeof core]).packs).toEqual([{ id: 'other', version: '1.0.0' }])
  })

  it('has two scenarios to play: the usual path of an order, and the database being down', () => {
    const example = exampleModel([core])
    const flows = flowsOf(example)

    expect(flows.map((flow) => [flow.name, stepsOf(example, flow).length])).toEqual([
      ['Place an order', 8],
      ['The database is down', 5],
    ])
    // The second plays the first three steps of the first, then its own.
    expect(stepsOf(example, flows[1]!).slice(0, 3)).toEqual(stepsOf(example, flows[0]!).slice(0, 3))
    // The step where the database is down shows it with a cross.
    expect(stepsOf(example, flows[1]!).find((step) => step.id === 'o9')?.failedNodes).toEqual(['db1'])
    // Every step names a connection or a block that is in the diagram.
    for (const flow of flows) {
      for (const step of flow.steps) {
        if (step.edge !== undefined) expect(example.edges.some((edge) => edge.id === step.edge)).toBe(true)
        for (const id of [...(step.nodes ?? []), ...(step.failedNodes ?? [])]) expect(example.nodes.some((node) => node.id === id)).toBe(true)
      }
    }
    expect(playableOf(example)).toHaveLength(2)
  })

  it('gives every block room for its name and for the line under it, each on one line', () => {
    const example = exampleModel([core])

    for (const node of example.nodes) {
      const lines = blockLines(node.name, blockSummary([core], node.type, node.props), example.layout[node.id]!.w)
      expect([lines.name.length, lines.summary.length], node.name).toEqual([1, 1])
    }
  })

  it('lays the blocks out without any two of them overlapping', () => {
    const layouts = Object.values(exampleModel([core]).layout)

    for (const a of layouts) {
      for (const b of layouts) {
        const overlaps = a !== b && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
        expect(overlaps).toBe(false)
      }
    }
  })

  it('provides a two-level orders bundle with "A checkout, all the way down" tracing across levels', () => {
    const bundle = ordersBundle([core])
    expect(bundle.model.level).toBe('containers')
    expect(bundle.others).toHaveLength(1)
    const api = bundle.others[0]!
    expect(api.model.level).toBe('components')
    expect(bundle.model.nodes.find((n) => n.id === 'svc1')?.opens).toBe(api.id)

    const checkout = bundle.model.flows?.find((f) => f.name === 'A checkout, all the way down')
    expect(checkout).toBeDefined()
    const diagrams = new Map([
      [bundle.id, bundle.model],
      [api.id, api.model],
    ])
    const places = traceOf(bundle.id, checkout!.steps, diagrams)
    expect(places.some((p) => p.missing)).toBe(false)
    expect(places.some((p) => p.diagramId === api.id && p.depth === 1)).toBe(true)
    expect(places.at(-1)?.diagramId).toBe(bundle.id)
    expect(places.at(-1)?.depth).toBe(0)
  })
})
