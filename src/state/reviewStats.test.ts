import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as importExport from '../io/importExport.ts'
import { core } from '../packs/core/manifest.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { downloadReviewStats, observeModel, resetResolved, resolvedOf, reviewStatsOf, statsOfDiagram } from './reviewStats.ts'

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
})

describe('the counts the browser holds', () => {
  beforeEach(() => {
    resetResolved()
  })

  it('says them per diagram, and in total', () => {
    observeModel('d1', oneInstance(), [core])
    observeModel('d1', twoInstances(), [core])
    const diagrams = [
      { id: 'd1', name: 'Orders', model: twoInstances(), viewport: { x: 0, y: 0, zoom: 1 }, savedAt: 1 },
      { id: 'd2', name: 'Empty', model: model([]), viewport: { x: 0, y: 0, zoom: 1 }, savedAt: 2 },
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
    const diagrams = [{ id: 'd1', name: 'Orders', model: twoInstances(), viewport: { x: 0, y: 0, zoom: 1 }, savedAt: 1 }]

    downloadReviewStats(diagrams, () => [core])

    expect(give).toHaveBeenCalledOnce()
    const [blob, name] = give.mock.calls[0]!
    expect(name).toMatch(/^review-stats-\d{4}-\d{2}-\d{2}\.json$/)
    const said = JSON.parse(await blob.text())
    expect(said.totals.raised).toBeGreaterThan(0)
    expect(Object.keys(said)).toEqual(['generatedAt', 'totals', 'diagrams'])
  })
})
