import { expect, it, vi } from 'vitest'

/*
 * What the whole-system review must not cost (phase 5A): a diagram's rules are asked once, however
 * often the review, the status bar or the map read it, and reading it again — as a camera move makes
 * the page redraw — asks nothing. Only an edit to the diagram on screen asks its rules again, and
 * then only its own. The counting here wraps the real engine, so the questions are the real ones.
 */

const runs = vi.hoisted(() => [] as unknown[])

vi.mock('../rules/engine.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../rules/engine.ts')>()
  return {
    ...actual,
    runRules: (...args: Parameters<typeof actual.runRules>) => {
      runs.push(args[0])
      return actual.runRules(...args)
    },
  }
})

import { coreFindings, openedTrap, stored } from '../testing/fixtures.ts'
import { findingKey } from '../rules/types.ts'
import type { Model } from '../model/types.ts'
import type { StoredDiagram } from './storage.ts'
import { systemReviewOf } from './systemReview.ts'

/** A copy of the trap drawing kept as a diagram, with all but one of its findings put aside. */
async function diagramAskingOnce(id: string, name: string, over: Partial<StoredDiagram> = {}): Promise<StoredDiagram> {
  const kept = await openedTrap()
  const all = coreFindings(kept)
  const aside = all.slice(1).map((finding) => findingKey(finding))
  const model: Model = { ...kept, dismissed: aside }
  return stored(id, name, [], { ...over, model })
}

/** One system of three diagrams, its ids ending in the mark given, so tests share no cache entries. */
async function aSystemOfThree(mark: string): Promise<StoredDiagram[]> {
  const root = await diagramAskingOnce(`root-${mark}`, 'Root', { systemId: `system-${mark}` })
  const api = await diagramAskingOnce(`api-${mark}`, 'Payment API', { systemId: `system-${mark}`, parent: { diagramId: root.id, blockId: 'api' } })
  const fraud = await diagramAskingOnce(`fraud-${mark}`, 'Fraud detection', { systemId: `system-${mark}`, parent: { diagramId: api.id, blockId: 'fraud' } })
  return [root, api, fraud]
}

it('asks each diagram of the system once, however often the review is read', async () => {
  const diagrams = await aSystemOfThree('a')
  const asked = runs.length
  const review = systemReviewOf(diagrams, 'root-a')
  expect(review.total).toBe(3)
  // The whole tree: root, API and fraud — once each.
  expect(runs.length - asked).toBe(3)
  // Reading it again — the redraw a camera move makes, with nothing changed — asks nothing.
  systemReviewOf(diagrams, 'root-a')
  expect(runs.length - asked).toBe(3)
})

it('asks an edited diagram its rules again, and the rest of the tree only the once', async () => {
  const diagrams = await aSystemOfThree('b')
  const asked = runs.length
  systemReviewOf(diagrams, 'root-b')
  expect(runs.length - asked).toBe(3)
  // One question put aside on the diagram on screen, before the save: a new model, so its own rules
  // are asked again — and no other diagram's.
  const api = diagrams[1]!
  const stillAsked = coreFindings(api.model)
  const edited = diagrams.map((diagram) =>
    diagram.id === api.id ? { ...diagram, model: { ...api.model, dismissed: api.model.dismissed.concat(findingKey(stillAsked[0]!)) } } : diagram,
  )
  // Counted from here, so the probe above is not held against the review.
  const before = runs.length
  const review = systemReviewOf(edited, 'root-b', api.id)
  expect(runs.length - before).toBe(1)
  expect(review.total).toBe(2)
})
