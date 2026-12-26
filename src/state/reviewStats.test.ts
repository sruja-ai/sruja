import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as importExport from '../io/importExport.ts'
import { core } from '../packs/core/manifest.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { downloadReviewStats, observeModel, observeOpenDiagram, resetResolved, resolvedOf, reviewStatsOf, statsOfDiagram } from './reviewStats.ts'
import { createInitialState, useDiagram } from './store.ts'
import { useDiagrams } from './diagrams.ts'

/** One instance of one service, called from outside: the review asks about it, at one question at least. */
const oneInstance = () => model([node('visitor', 'user'), node('api', 'service')], [edge('visitor', 'api')])
const twoInstances = () => model([node('visitor', 'user'), node('api', 'service', { instances: 2 })], [edge('visitor', 'api')])

describe('the counts of one diagram', () => {
  it('says what was raised, and how much of it was put aside, apart', () => {
    const said = statsOfDiagram(oneInstance(), [core])

    expect(said.raised).toBeGreaterThan(0)
    expect(said.putAside).toBe(0)
  })

  it('keeps a question put aside in what was raised, and out of what is open', () => {
    const open = statsOfDiagram(oneInstance(), [core])
    const putAside = statsOfDiagram(model([node('visitor', 'user'), node('api', 'service')], [edge('visitor', 'api')], ['core-single-instance-service:api']), [core])

    expect(putAside.raised).toBe(open.raised)
    expect(putAside.putAside).toBe(open.putAside + 1)
  })

  it('counts two certainties of one question as two cards, so what is put aside never goes below nothing', () => {
    // The same overrun asked twice, proven on one call and resting on a guess on the other: two
    // cards of one question family, so raised and open must count the same way.
    const pair = () =>
      model(
        [node('a', 'service'), node('b', 'service'), node('c1', 'service'), node('c2', 'service')],
        [
          edge('a', 'b', { timeoutMs: 100 }),
          edge('b', 'c1', { timeoutMs: 60000, retries: 3 }),
          { ...edge('b', 'c2', { timeoutMs: 60000, retries: 3 }), evidence: { retries: { origin: 'inferred' } } },
        ],
      )

    const whole = statsOfDiagram(pair(), [core])
    expect(whole.putAside).toBe(0)
    const half = statsOfDiagram({ ...pair(), dismissed: ['core-timeout-budget:b->c1'] }, [core])
    expect(half.raised).toBe(whole.raised)
    expect(half.putAside).toBe(whole.putAside + 1)
  })

  it('asks nothing of a diagram with nothing in it', () => {
    const said = statsOfDiagram(model([]), [core])

    expect(said.raised).toBe(0)
    expect(said.putAside).toBe(0)
  })
})

describe('a question settled by a change', () => {
  beforeEach(() => {
    resetResolved()
  })

  it('counts one that was open and is gone, and not one put aside', () => {
    observeModel('d1', oneInstance(), [core])
    observeModel('d1', twoInstances(), [core])

    expect(resolvedOf('d1')).toBe(1)

    resetResolved()
    observeModel('d1', oneInstance(), [core])
    observeModel('d1', model([node('visitor', 'user'), node('api', 'service')], [edge('visitor', 'api')], ['core-single-instance-service:api']), [core])

    expect(resolvedOf('d1')).toBe(0)
  })

  it('is kept per diagram, and counted once', () => {
    observeModel('d1', oneInstance(), [core])
    observeModel('d2', oneInstance(), [core])
    observeModel('d1', twoInstances(), [core])
    observeModel('d1', twoInstances(), [core])

    expect(resolvedOf('d1')).toBe(1)
    expect(resolvedOf('d2')).toBe(0)
  })

  it('counts a confirmation as settling the evidence question alone, not the card that merged into its twin', () => {
    // One overrun proven on one call, the same overrun on another resting on a guessed retry count,
    // and the guess's own evidence question. Confirming the guess proves the second overrun and
    // answers the evidence question; the unverified card joins its proven twin — the same question,
    // asked more firmly — and is not a second one the change settled.
    const pair = (confirmed: boolean) =>
      model(
        [node('a', 'service'), node('b', 'service'), node('c1', 'service'), node('c2', 'service')],
        [
          edge('a', 'b', { timeoutMs: 100 }),
          edge('b', 'c1', { timeoutMs: 60000, retries: 3 }),
          {
            ...edge('b', 'c2', { timeoutMs: 60000, retries: 3 }),
            evidence: confirmed ? { retries: { origin: 'inferred', confirmedBy: 'Asha', confirmedAt: '2026-12-21T00:00:00Z' } } : { retries: { origin: 'inferred' } },
          },
        ],
      )

    observeModel('d1', pair(false), [core])
    observeModel('d1', pair(true), [core])

    expect(resolvedOf('d1')).toBe(1)
  })

  it('counts a confirmation as settling the evidence question alone, on a call that has no proven twin', () => {
    // The same with one call only: its unverified card changes its on-screen name when the guess is
    // confirmed, and the timeout question is still asked, more firmly. Only the evidence question is gone.
    const call = (confirmed: boolean) =>
      model(
        [node('a', 'service'), node('b', 'service'), node('c', 'service')],
        [
          edge('a', 'b', { timeoutMs: 100 }),
          {
            ...edge('b', 'c', { timeoutMs: 60000, retries: 3 }),
            evidence: confirmed ? { retries: { origin: 'inferred', confirmedBy: 'Asha', confirmedAt: '2026-12-21T00:00:00Z' } } : { retries: { origin: 'inferred' } },
          },
        ],
      )

    observeModel('d1', call(false), [core])
    observeModel('d1', call(true), [core])

    expect(resolvedOf('d1')).toBe(1)
  })

  // A question is known by its saved key when it is counted as settled and when it is counted as back.
  // Under the card's name it would stay settled for the rest of the session as soon as it returned
  // having come out another way: proven, fixed, then back on a guess.
  it('stops counting a question as settled as soon as it is asked again, however it came out this time', () => {
    // The same call throughout; only what its caller waits, and whether its retries are confirmed, differ.
    const overrun = (state: 'proven' | 'fixed' | 'on a guess') =>
      model(
        [node('a', 'service'), node('b', 'service'), node('c', 'service')],
        [
          edge('a', 'b', { timeoutMs: state === 'fixed' ? 300000 : 100 }),
          {
            ...edge('b', 'c', { timeoutMs: 60000, retries: 3 }),
            ...(state === 'on a guess' ? { evidence: { retries: { origin: 'inferred' } } } : {}),
          },
        ],
      )

    observeModel('d1', overrun('proven'), [core])
    observeModel('d1', overrun('fixed'), [core])
    expect(resolvedOf('d1')).toBe(1)

    // The same question is asked again, as unverified: it is not one the session settled.
    observeModel('d1', overrun('on a guess'), [core])
    expect(resolvedOf('d1')).toBe(0)
  })

  // A proven result beside a longer one that rests on a guess is asked about by the proven one. Confirming
  // the guess changes the proof the card shows, from the shorter to the longer, and not the question: its
  // saved key stays, so the change settles the evidence question alone.
  const confirmed = { confirmedBy: 'Asha', confirmedAt: '2026-12-21T00:00:00Z' }
  const branches = (sure: boolean) =>
    model(
      [node('a', 'service'), node('b', 'service'), node('first', 'service'), node('second', 'service')],
      [
        edge('a', 'b', { latencyTargetMs: 100 }),
        { ...edge('b', 'first', { latencyTargetMs: 150 }), evidence: { latencyTargetMs: { origin: 'generated', tool: 'agent proposal', ...(sure ? confirmed : {}) } } },
        edge('b', 'second', { latencyTargetMs: 120 }),
      ],
    )
  const join = (sure: boolean) =>
    model(
      [node('g', 'service'), node('c', 'service'), node('b', 'service'), node('d', 'service')],
      [
        { ...edge('g', 'b', { retries: 3 }), evidence: { retries: { origin: 'inferred', ...(sure ? confirmed : {}) } } },
        edge('c', 'b', { retries: 2 }),
        edge('b', 'd', { retries: 1 }),
      ],
    )

  it('counts a confirmation as settling the evidence question alone when it only changes which latency path the card shows', () => {
    observeModel('d1', branches(false), [core])
    observeModel('d1', branches(true), [core])

    expect(resolvedOf('d1')).toBe(1)
  })

  it('counts a confirmation as settling the evidence question alone when it only changes which retry count the card shows', () => {
    // Six attempts proven beside eight that rest on a guess.
    observeModel('d1', join(false), [core])
    observeModel('d1', join(true), [core])

    expect(resolvedOf('d1')).toBe(1)
  })
})

describe('a question that ends because a retry count is no longer recorded', () => {
  const calls = (outer: number, inner: number | undefined, id = 'inner') =>
    model(
      [node('a', 'service', { instances: 2 }), node('b', 'service', { instances: 2 }), node('c', 'service', { instances: 2 })],
      [
        edge('a', 'b', { idempotent: true, circuitBreaker: true, timeoutMs: 9000, retries: outer }, 'outer'),
        edge('b', 'c', { idempotent: true, circuitBreaker: true, timeoutMs: 1000, ...(inner === undefined ? {} : { retries: inner }) }, id),
      ],
    )
  const settledAfter = (...drawings: ReturnType<typeof model>[]) => {
    resetResolved()
    for (const drawing of drawings) observeModel('d1', drawing, [core])
    return resolvedOf('d1')
  }

  it('is not counted until the count is recorded as an answer', () => {
    expect(settledAfter(calls(2, 2), calls(2, undefined))).toBe(0)
    expect(settledAfter(calls(2, 2), calls(2, undefined, 'imported'))).toBe(0)
    expect(settledAfter(calls(2, 2), calls(2, 0))).toBe(1)
    // The count can be cleared first and entered as 0 later, with other changes between.
    expect(settledAfter(calls(2, 2), calls(2, undefined), calls(2, undefined), calls(2, 0))).toBe(1)
    expect(settledAfter(calls(2, 2), calls(2, undefined), calls(2, 2))).toBe(0)
    expect(settledAfter(calls(2, 2), calls(2, undefined), { ...calls(2, undefined), edges: calls(2, undefined).edges.slice(0, 1) })).toBe(1)
  })

  it('stays counted when an answer of 0 is cleared later', () => {
    expect(settledAfter(calls(2, 2), calls(2, 0), calls(2, undefined))).toBe(1)
  })

  it('counts no question that was never asked', () => {
    // With the outer count raised, the lost inner count would raise the question, but the diagram never did.
    expect(settledAfter(calls(0, 2), calls(0, undefined), calls(2, undefined), calls(2, 0))).toBe(0)
  })
})

describe('a question settled as the app is used', () => {
  let stop: () => void = () => undefined
  beforeEach(() => {
    resetResolved()
    useDiagram.setState(createInitialState(), true)
  })
  afterEach(() => stop())

  /** Puts a diagram on screen the way the list of diagrams does: the drawing first, its id after. */
  const show = async (id: string, drawing: ReturnType<typeof model>) => {
    await useDiagram.getState().open(drawing)
    useDiagrams.setState({ id })
  }

  it('counts a question once, however often an undo brings it back and a redo settles it again', async () => {
    await show('d1', oneInstance())
    stop = observeOpenDiagram()

    useDiagram.getState().setProperties(['api'], [], { instances: 2 })
    expect(resolvedOf('d1')).toBe(1)

    for (let round = 0; round < 3; round++) {
      useDiagram.getState().undo()
      useDiagram.getState().redo()
    }
    expect(resolvedOf('d1')).toBe(1)

    // Undone, the question is open again: nothing is settled.
    useDiagram.getState().undo()
    expect(resolvedOf('d1')).toBe(0)
  })

  it('counts nothing when another diagram is opened, in the one left or the one arrived at', async () => {
    await show('d1', oneInstance())
    stop = observeOpenDiagram()
    // A change that settles nothing, so what d1 asks is what the next change of it is read against.
    useDiagram.getState().updateBlock('api', { name: 'Orders API' })

    await show('d2', model([]))
    await show('d1', oneInstance())
    await show('d2', model([]))

    expect(resolvedOf('d1')).toBe(0)
    expect(resolvedOf('d2')).toBe(0)
  })

  it('counts the first change after the page opens, against the diagram already on screen', async () => {
    await show('d1', oneInstance())
    stop = observeOpenDiagram()

    useDiagram.getState().setProperties(['api'], [], { instances: 2 })

    expect(resolvedOf('d1')).toBe(1)
  })
})

describe('the counts the browser holds', () => {
  beforeEach(() => {
    resetResolved()
  })

  it('says them per diagram, and in total', () => {
    observeModel('d1', oneInstance(), [core])
    observeModel('d1', twoInstances(), [core])
    const diagrams = [
      { id: 'd1', name: 'Orders', model: twoInstances(), viewport: { x: 0, y: 0, zoom: 1 }, savedAt: 1, systemId: '', parent: null },
      { id: 'd2', name: 'Empty', model: model([]), viewport: { x: 0, y: 0, zoom: 1 }, savedAt: 2, systemId: '', parent: null },
    ]

    const said = reviewStatsOf(diagrams, () => [core])

    expect(said.diagrams.map((one) => ({ id: one.id, name: one.name, raised: one.raised, putAside: one.putAside, resolved: one.resolved }))).toEqual([
      { id: 'd1', name: 'Orders', raised: said.diagrams[0]!.raised, putAside: 0, resolved: 1 },
      { id: 'd2', name: 'Empty', raised: 0, putAside: 0, resolved: 0 },
    ])
    expect(said.totals).toEqual({
      raised: said.diagrams[0]!.raised,
      putAside: 0,
      resolved: 1,
    })
  })

  it('offers the counts as a file, and sends nothing anywhere', async () => {
    // Handing a file over needs a browser, so the row is held to calling the one action that does it.
    const give = vi.spyOn(importExport, 'downloadBlob').mockImplementation(() => undefined)
    const diagrams = [{ id: 'd1', name: 'Orders', model: twoInstances(), viewport: { x: 0, y: 0, zoom: 1 }, savedAt: 1, systemId: '', parent: null }]

    downloadReviewStats(diagrams, () => [core])

    expect(give).toHaveBeenCalledOnce()
    const [blob, name] = give.mock.calls[0]!
    expect(name).toMatch(/^review-stats-\d{4}-\d{2}-\d{2}\.json$/)
    const said = JSON.parse(await blob.text())
    expect(said.totals.raised).toBeGreaterThan(0)
    expect(Object.keys(said)).toEqual(['generatedAt', 'totals', 'diagrams'])
  })
})
