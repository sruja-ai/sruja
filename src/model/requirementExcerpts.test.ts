import { describe, expect, it } from 'vitest'
import { cleanRequirementExcerpts, excerptsAbout, withoutRequirementExcerpts } from './requirementExcerpts.ts'

/*
 * Spike for issue #1551: the excerpt list is the well-shaped entries only, a shared copy leaves it
 * out entirely, and nothing here is a commitment to ship. These few pins keep the throwaway honest
 * while the three-arm test runs.
 */

const excerpt = { id: 'r1', text: 'Audit every state change.', targets: ['svc1'], sourceUrl: 'https://docs.example.com/req', sourceLabel: 'Requirements v1.2', copiedAt: '2026-12-20' }

describe('requirement excerpts (spike #1551)', () => {
  it('keeps the well-shaped ones and drops blanks and shapeless entries', () => {
    expect(cleanRequirementExcerpts(undefined)).toBeUndefined()
    expect(cleanRequirementExcerpts([])).toBeUndefined()
    expect(cleanRequirementExcerpts([{ id: 'r1', text: '   ' }, 'nope', null])).toBeUndefined()
    const cleaned = cleanRequirementExcerpts([excerpt, { id: 'r2', text: 'No targets yet.', targets: 'svc1' }])
    expect(cleaned).toEqual([excerpt, { id: 'r2', text: 'No targets yet.', targets: [] }])
  })

  it('answers with the excerpts a target carries', () => {
    const model = { requirements: [excerpt, { ...excerpt, id: 'r2', targets: ['db1'] }] }
    expect(excerptsAbout(model, 'svc1').map((one) => one.id)).toEqual(['r1'])
    expect(excerptsAbout(model, 'diagram')).toEqual([])
  })

  it('leaves the excerpts out of a copy that leaves this browser', () => {
    const model = { version: 1 as const, nodes: [], edges: [], layout: {}, dismissed: [], packs: [], requirements: [excerpt] }
    expect(withoutRequirementExcerpts(model).requirements).toBeUndefined()
    expect(withoutRequirementExcerpts({ version: 1 as const, nodes: [], edges: [], layout: {}, dismissed: [], packs: [] })).toEqual({ version: 1, nodes: [], edges: [], layout: {}, dismissed: [], packs: [] })
  })
})
