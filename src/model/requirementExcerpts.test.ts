import { describe, expect, it } from 'vitest'
import { cleanRequirementExcerpts, excerptsAbout, withoutRequirementExcerpts } from './requirementExcerpts.ts'
import { sharedModel } from './sharedModel.ts'
import type { RequirementExcerpt } from './types.ts'

/*
 * Spike for issue #1551: the excerpt list is the well-shaped entries only, a shared copy leaves it
 * out entirely, and nothing here is a commitment to ship. These pins keep the throwaway honest while
 * the three-arm test runs: nothing is rewritten or dropped without a warning, stored data that never
 * went through the cleaner cannot crash the inspector, and no share copy carries an excerpt or its
 * source address.
 */

const excerpt = (over: Partial<RequirementExcerpt> = {}): RequirementExcerpt => ({
  id: 'r1',
  text: 'Audit every state change.',
  targets: ['svc1'],
  sourceUrl: 'https://docs.example.com/req',
  sourceLabel: 'Requirements v1.2',
  copiedAt: '2026-12-20',
  ...over,
})

describe('requirement excerpts (spike #1551)', () => {
  it('keeps the well-shaped ones and says every drop or rewrite', () => {
    expect(cleanRequirementExcerpts(undefined)).toBeUndefined()
    expect(cleanRequirementExcerpts([])).toBeUndefined()
    const warnings: string[] = []
    const cleaned = cleanRequirementExcerpts([excerpt(), { id: 'r2', text: 'No targets yet.', targets: 'svc1' }, { text: 'no id' }, 'nope', excerpt({ id: 'r3', sourceUrl: undefined, copiedAt: undefined })], warnings)
    expect(cleaned).toEqual([excerpt(), { id: 'r2', text: 'No targets yet.', targets: [] }, { id: 'r3', text: 'Audit every state change.', targets: ['svc1'], sourceLabel: 'Requirements v1.2' }])
    expect(warnings.some((one) => one.includes('requirements "r2"') && one.includes('targets'))).toBe(true)
    expect(warnings.some((one) => one.includes('without an id'))).toBe(true)
    expect(warnings.some((one) => one.includes('not a record'))).toBe(true)
    expect(warnings.filter((one) => one.includes('requirements "r3"')).length).toBe(2)
  })

  it('says when the whole list is not a list, so the file can keep it as written', () => {
    const warnings: string[] = []
    expect(cleanRequirementExcerpts('not-a-list', warnings)).toBeUndefined()
    expect(warnings.some((one) => one.includes('kept exactly as it was written'))).toBe(true)
  })

  it('answers with the excerpts a target carries, skipping entries stored dirty', () => {
    const model = { requirements: [excerpt(), excerpt({ id: 'r2', targets: ['db1'] })] }
    expect(excerptsAbout(model, 'svc1').map((one) => one.id)).toEqual(['r1'])
    expect(excerptsAbout(model, 'diagram')).toEqual([])
    const dirty = { requirements: ['nope', null, { id: 'r1', text: 'x' }, { id: 'r9', text: 'y', targets: 'svc1' }] } as unknown as { requirements: RequirementExcerpt[] }
    expect(() => excerptsAbout(dirty, 'svc1')).not.toThrow()
    expect(excerptsAbout(dirty, 'svc1')).toEqual([])
    expect(() => excerptsAbout({ requirements: 'not-a-list' } as unknown as { requirements: RequirementExcerpt[] }, 'svc1')).not.toThrow()
  })

  it('leaves the excerpts and their source addresses out of a shared copy, for a workspace too', () => {
    const model = { version: 1 as const, nodes: [], edges: [], layout: {}, dismissed: [], packs: [], requirements: [excerpt()] }
    for (const readers of ['anyone', 'workspace'] as const) {
      const shared = JSON.stringify(sharedModel(model, false, readers))
      expect(shared).not.toContain('Audit every state change.')
      expect(shared).not.toContain('docs.example.com')
    }
    expect(withoutRequirementExcerpts(model).requirements).toBeUndefined()
    expect(withoutRequirementExcerpts({ version: 1 as const, nodes: [], edges: [], layout: {}, dismissed: [], packs: [] })).toEqual({ version: 1, nodes: [], edges: [], layout: {}, dismissed: [], packs: [] })
  })
})
