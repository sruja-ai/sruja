import { describe, expect, it } from 'vitest'
import { parseModel } from './validate.ts'
import { cleanRequirementExcerpts, excerptsAbout, withoutRequirementExcerpts } from './requirementExcerpts.ts'
import { sharedModel } from './sharedModel.ts'
import { core } from '../packs/core/manifest.ts'
import type { RequirementExcerpt } from './types.ts'

/*
 * Spike for issue #1551: the excerpt list is the well-shaped entries only, a shared copy leaves it
 * out entirely, and nothing here is a commitment to ship. These pins keep the throwaway honest while
 * the three-arm test runs: nothing is rewritten or dropped without a warning, stored data that never
 * went through the cleaner cannot crash the inspector or reach it unread, and no share copy carries
 * an excerpt or its source address.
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
  it('keeps the well-shaped ones and says every drop, rewrite and unknown field', () => {
    expect(cleanRequirementExcerpts(undefined)).toBeUndefined()
    expect(cleanRequirementExcerpts([])).toBeUndefined()
    const warnings: string[] = []
    const cleaned = cleanRequirementExcerpts([excerpt(), { id: 'r2', text: 'No targets yet.', targets: 'svc1' }, { text: 'no id' }, 'nope', { ...excerpt({ id: 'r3' }), section: '5.3' }], warnings)
    expect(cleaned).toEqual([excerpt(), { id: 'r2', text: 'No targets yet.', targets: [] }, excerpt({ id: 'r3' })])
    expect(warnings.some((one) => one.includes('requirements "r2"') && one.includes('targets'))).toBe(true)
    expect(warnings.some((one) => one.includes('the field "section" of the entry "r3"'))).toBe(true)
    expect(warnings.some((one) => one.includes('without an id or a text, so it is left out'))).toBe(true)
    expect(warnings.some((one) => one.includes('not a record, so it is left out'))).toBe(true)
  })

  it('says when nothing readable remains, where the list is kept as written instead of left out', () => {
    const warnings: string[] = []
    expect(cleanRequirementExcerpts('not-a-list', warnings)).toBeUndefined()
    expect(warnings.some((one) => one.includes('kept exactly as it was written'))).toBe(true)
    const allUnreadable: string[] = []
    expect(cleanRequirementExcerpts([{ text: 'no id' }], allUnreadable)).toBeUndefined()
    expect(allUnreadable.some((one) => one.includes('the list is kept as it was written and shown nowhere'))).toBe(true)
    const mixed: string[] = []
    expect(cleanRequirementExcerpts([excerpt(), { text: 'no id' }], mixed)?.length).toBe(1)
    expect(mixed.some((one) => one.includes('without an id or a text, so it is left out'))).toBe(true)
  })

  it('says a rewrite or a drop of one field, down to a trimmed space and an unreadable target', () => {
    const warnings: string[] = []
    const cleaned = cleanRequirementExcerpts(
      [{ id: ' r1 ', text: '  Keep the spacing.  ', targets: ['svc1', 42, '', null, ' db1 '], sourceUrl: 42, sourceLabel: ' Requirements v1 ', copiedAt: 7 }],
      warnings,
    )
    expect(cleaned).toEqual([{ id: 'r1', text: 'Keep the spacing.', targets: ['svc1', 'db1'], sourceLabel: 'Requirements v1' }])
    expect(warnings.some((one) => one.includes('the id is kept without its surrounding spaces'))).toBe(true)
    expect(warnings.some((one) => one.includes('the text is kept without its surrounding spaces'))).toBe(true)
    expect(warnings.some((one) => one.includes('the sourceLabel is kept without its surrounding spaces'))).toBe(true)
    expect(warnings.some((one) => one.includes('a target is kept without its surrounding spaces'))).toBe(true)
    expect(warnings.some((one) => one.includes('a target that is not a name, so it is left out'))).toBe(true)
    expect(warnings.some((one) => one.includes('an empty target, so it is left out'))).toBe(true)
    expect(warnings.some((one) => one.includes('the sourceUrl is not an address, so it is left out'))).toBe(true)
    expect(warnings.some((one) => one.includes('the copiedAt is not text, so it is left out'))).toBe(true)
    // What was rewritten is said, and what never happened is not.
    expect(warnings.some((one) => one.includes('the sourceUrl is kept without'))).toBe(false)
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

  it('reaches the section only through the reader: an unreadable list is kept raw and shown nowhere', async () => {
    const drawing = {
      version: 1,
      nodes: [{ id: 'svc1', type: 'service', name: 'Orders API', props: {} }],
      edges: [],
      layout: { svc1: { x: 0, y: 0, w: 200, h: 64 } },
      dismissed: [],
      packs: [],
    }
    const unreadable = await parseModel({ ...drawing, requirements: 'not-a-list' }, [core])
    expect(unreadable.ok).toBe(true)
    if (!unreadable.ok) return
    expect(unreadable.warnings.some((one) => one.includes('requirements'))).toBe(true)
    expect(unreadable.model.requirements).toEqual('not-a-list')
    expect(excerptsAbout(unreadable.model, 'svc1')).toEqual([])
    const noId = await parseModel({ ...drawing, requirements: [{ text: 'Audit every state change.', targets: ['svc1'] }] }, [core])
    expect(noId.ok).toBe(true)
    if (!noId.ok) return
    expect(noId.warnings.some((one) => one.includes('without an id or a text'))).toBe(true)
    expect(excerptsAbout(noId.model, 'svc1')).toEqual([])
  })
})
