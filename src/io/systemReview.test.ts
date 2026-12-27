import { expect, it } from 'vitest'
import { coreFindings, node, openedTrap, stored } from '../testing/fixtures.ts'
import { findingKey } from '../rules/types.ts'
import { questionKey, mergeFindings } from '../rules/engine.ts'
import type { Comment, Model } from '../model/types.ts'
import type { StoredDiagram } from './storage.ts'
import { childQuestionLinks, reviewQuestionKey, systemReviewOf } from './systemReview.ts'

/*
 * The whole-system review (the systems change, phase 5A). The questions of one system, added up
 * through its tree and grouped diagram by diagram, so a reviewer can see every open question of a
 * system in one place and jump to the diagram each is asked in. The numbers here are the ones the
 * plan's fixture names: a Payments tree asking 2 on its root, 3 on its API, 4 on the fraud diagram
 * under the API, nothing on the ledger beside it, and another system asking 7.
 */

/** A copy of the trap drawing kept as a diagram, with all but `open` of its findings put aside. `blocks` are extra blocks it carries, for its children to hang from. */
async function diagramAsking(id: string, name: string, open: number, over: Partial<StoredDiagram> = {}, blocks: string[] = []): Promise<StoredDiagram> {
  const kept = await openedTrap()
  const drawn: Model = { ...kept, nodes: [...kept.nodes, ...blocks.map((id) => node(id, 'service'))] }
  const all = mergeFindings(coreFindings(drawn))
  if (all.length < open) throw new Error(`the trap drawing asks only ${all.length}; ${open} were asked for`)
  const aside = all.slice(open).flatMap(card => card.findings).map((finding) => findingKey(finding))
  const model: Model = { ...drawn, dismissed: aside }
  return stored(id, name, [], { ...over, model })
}

/** The plan's fixture: Payments (2 / 3 / 4 / 0) and a second system asking 7, as kept diagrams. */
async function theTwoSystems(): Promise<StoredDiagram[]> {
  const root = await diagramAsking('root', 'Payments overview', 2, { systemId: 'pay' }, ['api', 'ledger'])
  const api = await diagramAsking('api', 'Payment API', 3, { systemId: 'pay', parent: { diagramId: 'root', blockId: 'api' } }, ['fraud'])
  const fraud = await diagramAsking('fraud', 'Fraud detection', 4, { systemId: 'pay', parent: { diagramId: 'api', blockId: 'fraud' } })
  const ledger = await diagramAsking('ledger', 'Ledger', 0, { systemId: 'pay', parent: { diagramId: 'root', blockId: 'ledger' } })
  const booking = await diagramAsking('bookroot', 'Booking service', 7, { systemId: 'book' })
  return [root, api, fraud, ledger, booking]
}

it('adds the questions of the system on show up through its tree, and leaves other systems out', async () => {
  const review = systemReviewOf(await theTwoSystems(), 'root')
  expect(review.total).toBe(9)
  expect(review.own.get('root')).toBe(2)
  expect(review.own.get('api')).toBe(3)
  expect(review.own.get('fraud')).toBe(4)
  expect(review.subtree.get('api')).toBe(7)
  expect(review.subtree.get('root')).toBe(9)
  expect(review.subtree.get('fraud')).toBe(4)
})

it('groups the questions diagram by diagram in tree order, with quiet diagrams and the path each hangs from', async () => {
  const review = systemReviewOf(await theTwoSystems(), 'root')
  expect(review.diagrams.map((group) => [group.diagramId, group.name, group.count])).toEqual([
    ['root', 'Payments overview', 2],
    ['api', 'Payment API', 3],
    ['fraud', 'Fraud detection', 4],
  ])
  expect(review.diagrams[0]!.path).toEqual([])
  expect(review.diagrams[1]!.path).toEqual(['Payments overview'])
  expect(review.diagrams[2]!.path).toEqual(['Payments overview', 'Payment API'])
  expect(review.diagrams.every((group) => group.questions.length > 0)).toBe(true)
})

it('asks nothing of a system nobody is looking at, and of a diagram that is not kept', async () => {
  const diagrams = await theTwoSystems()
  expect(systemReviewOf(diagrams, null).total).toBe(0)
  expect(systemReviewOf(diagrams, 'no-such-diagram').total).toBe(0)
  // The booking system, seen from its own root, asks its seven and nothing of Payments.
  const booking = systemReviewOf(diagrams, 'bookroot')
  expect(booking.total).toBe(7)
  expect(booking.diagrams.map((group) => group.diagramId)).toEqual(['bookroot'])
})

it('tells the same question of two diagrams apart by the diagram it is asked in', async () => {
  const review = systemReviewOf(await theTwoSystems(), 'root')
  const askedOfApi = review.diagrams[1]!.questions
  const askedOfFraud = review.diagrams[2]!.questions
  // The trap copies ask the same things of the same-named blocks.
  expect(askedOfApi.length).toBeGreaterThan(0)
  expect(questionKey(askedOfApi[0]!)).toBe(questionKey(askedOfFraud[0]!))
  expect(reviewQuestionKey('api', askedOfApi[0]!)).not.toBe(reviewQuestionKey('fraud', askedOfFraud[0]!))
})

it('counts a question put aside before the save as no longer asked, the way the exit test reads', async () => {
  const diagrams = await theTwoSystems()
  const api = diagrams[1]!
  const asked = coreFindings(api.model)
  // The rules leave the put-aside out, so what they still ask is put aside one by one from the front.
  const oneMoreAside = api.model.dismissed.concat(findingKey(asked[0]!))
  const edited = diagrams.map((diagram) => (diagram.id === 'api' ? { ...diagram, model: { ...diagram.model, dismissed: oneMoreAside } } : diagram))
  // The question is put aside before the save, so the edited diagram is the one on screen.
  const review = systemReviewOf(edited, 'root', 'api')
  expect(review.total).toBe(8)
  expect(review.own.get('api')).toBe(2)
  expect(review.subtree.get('api')).toBe(6)
  expect(childQuestionLinks(edited, 'root', 'api')).toEqual([{ diagramId: 'api', blockId: 'api', name: 'Payment API', count: 2 }])
})

it('leaves an answered question out of the counts, as the review tab does', async () => {
  const diagrams = await theTwoSystems()
  const review = systemReviewOf(diagrams, 'root')
  const answered = review.diagrams[0]!.questions[0]!
  const comment: Comment = { id: 'c1', target: questionKey(answered), author: 'Ada', at: '2026-12-16T00:00:00Z', text: 'Kept as it is.' }
  const root = diagrams[0]!
  const withAnswer = diagrams.map((diagram) => (diagram.id === 'root' ? { ...root, model: { ...root.model, comments: [comment] } } : diagram))
  const after = systemReviewOf(withAnswer, 'root', 'root')
  expect(after.own.get('root')).toBe(1)
  expect(after.total).toBe(8)
  expect(after.diagrams[0]!.questions.some((question) => questionKey(question) === questionKey(answered))).toBe(false)
})

it('names what a question is about the way a card here says it', async () => {
  const review = systemReviewOf(await theTwoSystems(), 'root')
  const group = review.diagrams[0]!
  // A block by its name, a connection by its two ends.
  expect(group.nameOf('c')).toBe('Mobile app')
  expect(group.nameOf('e9')).toContain(' → ')
  expect(group.nameOf('no-such-thing')).toBe('no-such-thing')
})

it('points at the direct children that have questions, with what each child asks on its own', async () => {
  const diagrams = await theTwoSystems()
  expect(childQuestionLinks(diagrams, 'root')).toEqual([{ diagramId: 'api', blockId: 'api', name: 'Payment API', count: 3 }])
  // The review of the system carries the same pointing for the diagram on show.
  expect(systemReviewOf(diagrams, 'root').children).toEqual([{ diagramId: 'api', blockId: 'api', name: 'Payment API', count: 3 }])
  // The root itself has no parent, so no child links are read from it.
  expect(childQuestionLinks(diagrams, 'fraud')).toEqual([])
})
