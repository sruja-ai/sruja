import { describe, expect, it } from 'vitest'
import { bindingFor, paymentsDrawing, withBindings } from '../../src/testing/decisionBindingsFixture.ts'
import { revisionOf } from './readInput.ts'
import { reviewDiagram, reviewsForDiff } from './review.ts'
import { nodeRegistry } from './packs.ts'

/*
 * A review carries what could not be checked of the drawing's bound decisions (#1124) beside its
 * findings: the gate reads both, and a file of several diagrams keeps each check with its diagram.
 */

const sourceOf = (diagram: unknown) => {
  const bytes = new TextEncoder().encode(JSON.stringify(diagram))
  return { path: 'drawing.json', bytes, revision: revisionOf(bytes) }
}

describe('the unresolved checks of a review', () => {
  it('a review carries its unresolved checks, and nothing when every binding can be checked', async () => {
    const unresolved = await reviewDiagram(withBindings(paymentsDrawing(), [bindingFor({ serviceId: 'svc-gone' })]), nodeRegistry(), sourceOf({}))
    expect(unresolved.unresolved).toEqual([{ source: 'decision-binding', decisionId: 'd1', reasons: ['service-not-found'] }])

    const checked = await reviewDiagram(withBindings(paymentsDrawing(), [bindingFor()]), nodeRegistry(), sourceOf({}))
    expect(checked.unresolved).toEqual([{ source: 'decision-binding', decisionId: 'd1', reasons: ['no-applicable-access'] }])
    expect((await reviewDiagram(paymentsDrawing(), nodeRegistry(), sourceOf({}))).unresolved).toEqual([])
  })

  it('a file of several diagrams keeps each review with the saved id of its diagram', async () => {
    const bound = withBindings(paymentsDrawing(), [bindingFor({ serviceId: 'svc-gone' })])
    const reviews = await reviewsForDiff(sourceOf({ diagrams: [{ id: 'top', name: 'Top', model: paymentsDrawing() }, { id: 'payments', name: 'Payments', model: bound }] }), nodeRegistry())
    expect(reviews.map((review) => [review.diagramId, review.unresolved.length])).toEqual([['top', 0], ['payments', 1]])
  })
})
