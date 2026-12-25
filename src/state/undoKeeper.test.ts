import { beforeEach, describe, expect, it } from 'vitest'
import { edge, model, node } from '../testing/fixtures.ts'
import { emptyHistory } from './history.ts'
import { keepUndo, KEPT_STEPS, keptUndo, UNDO_KEY, useUndoStorage } from './undoKeeper.ts'

/* A stand-in for the tab's storage, with the same two calls the app makes on it. */
const tab = () => {
  const items = new Map<string, string>()
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  }
}

const first = model([node('svc', 'service')])
const second = model([node('svc', 'service'), node('db', 'database')], [edge('svc', 'db')])

describe('the steps back that are kept with the tab', () => {
  let where: ReturnType<typeof tab>

  beforeEach(() => {
    where = tab()
    useUndoStorage(where)
  })

  it('are kept for a diagram, and come back to it and to no other', () => {
    keepUndo('lake', { past: [first, second], future: [] }, second)

    expect(keptUndo('lake', second)).toEqual({ past: [first, second], future: [] })
    expect(keptUndo('orders', second)).toEqual(emptyHistory())
  })

  it('are none when another tab saved the diagram since, or when an older version kept them without a mark of the drawing', () => {
    keepUndo('lake', { past: [first], future: [] }, second)
    expect(keptUndo('lake', model([node('svc', 'service'), node('cache', 'cache')]))).toEqual(emptyHistory())

    where.setItem(UNDO_KEY, JSON.stringify({ diagramId: 'lake', past: [first] }))
    expect(keptUndo('lake', second)).toEqual(emptyHistory())
  })

  it('leave out a step with a policy that does not read, and every step before it', () => {
    const unread = { ...first, policies: [{ schemaVersion: 2, id: 'acme' }] } as unknown as typeof first
    keepUndo('lake', { past: [first, unread, second], future: [] }, second)

    expect(keptUndo('lake', second).past).toEqual([second])
  })

  it('are not the steps forward', () => {
    keepUndo('lake', { past: [first], future: [second, first] }, second)

    expect(keptUndo('lake', second)).toEqual({ past: [first], future: [] })
  })

  it('leave out what an older version trimmed, and every step before it, when the diagram has more block types than the limit', () => {
    const defining = (from: number, to: number) => ({
      ...first,
      blocks: Array.from({ length: to - from + 1 }, (_, at) => ({ type: `own${from + at}`, label: `Own ${from + at}`, extends: 'database', category: 'Data', colour: '#4F6BED' })),
    })
    const whole = defining(1, 23)
    // Trimmed to the first twenty, and trimmed and then added to: as long as the limit allows, and still short of three types.
    for (const lacking of [defining(1, 20), { ...first, blocks: [...defining(1, 20).blocks, ...defining(30, 30).blocks] }]) {
      keepUndo('lake', { past: [whole, lacking, whole], future: [] }, whole)
      expect(keptUndo('lake', whole).past).toEqual([whole])
    }
    // Taking types away leaves steps with more of them, which are as they were.
    keepUndo('lake', { past: [whole, defining(1, 22)], future: [] }, defining(1, 21))
    expect(keptUndo('lake', defining(1, 21)).past).toHaveLength(2)
    // Within the limit nothing was trimmed, so a step before a type was added stays.
    keepUndo('lake', { past: [defining(1, 2)], future: [] }, defining(1, 3))
    expect(keptUndo('lake', defining(1, 3)).past).toHaveLength(1)
  })

  it('go when the diagram has none left', () => {
    keepUndo('lake', { past: [first], future: [] }, second)
    keepUndo('lake', emptyHistory(), second)

    expect(keptUndo('lake', second)).toEqual(emptyHistory())
  })

  it('keep only the newest ones', () => {
    const steps = Array.from({ length: KEPT_STEPS + 5 }, (_, at) => model([node(`n${at}`, 'service')]))
    keepUndo('lake', { past: steps, future: [] }, second)

    expect(keptUndo('lake', second).past.map((step) => step.nodes[0]?.id)).toEqual(steps.slice(-KEPT_STEPS).map((step) => step.nodes[0]?.id))
  })

  it('leave the oldest out when there is too much to keep, and all of them when even one is too much', () => {
    // Each of these is more than half the room, so two of them never fit together.
    const large = model([node('n', 'service', { note: 'x'.repeat(1_100_000) })])
    keepUndo('lake', { past: [first, large, large], future: [] }, second)
    expect(keptUndo('lake', second).past).toEqual([large])

    // One that is too big on its own leaves nothing to keep.
    const tooBig = model([node('n', 'service', { note: 'x'.repeat(2_100_000) })])
    keepUndo('lake', { past: [large, tooBig], future: [] }, second)
    expect(keptUndo('lake', second)).toEqual(emptyHistory())
  })

  it('are none when nothing was kept, when the text does not read back, or when it is not a list of diagrams', () => {
    expect(keptUndo('lake', second)).toEqual(emptyHistory())

    where.setItem(UNDO_KEY, '{not json')
    expect(keptUndo('lake', second)).toEqual(emptyHistory())

    where.setItem(UNDO_KEY, JSON.stringify({ diagramId: 'lake', past: [{ id: 's1' }] }))
    expect(keptUndo('lake', second)).toEqual(emptyHistory())

    where.setItem(UNDO_KEY, 'null')
    expect(keptUndo('lake', second)).toEqual(emptyHistory())
  })

  it('are kept nowhere when there is no storage for the tab, which is no reason to stop', () => {
    useUndoStorage(null)

    expect(() => keepUndo('lake', { past: [first], future: [] }, second)).not.toThrow()
    expect(keptUndo('lake', second)).toEqual(emptyHistory())
  })
})
