import { describe, expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { assess, dimensions } from './maturity.ts'

describe('architecture maturity', () => {
  it('does not promote an empty flow, a note or an orphan connection', () => {
    const drawing = model([node('text', 'note')], [edge('x', 'y')])
    drawing.flows = [{ id: 'a', name: 'Empty', steps: [] }]
    expect(dimensions(drawing, [core]).map(area => assess(area, ['review']).stage)).toEqual(['Concept', 'Concept', 'Concept'])
  })

  it('keeps explicit human confirmation separate from a review of the design', () => {
    const block = { ...node('web', 'service'), evidence: { '': { origin: 'inferred' as const, confirmedBy: 'Owner' } } }
    const drawing = model([block])
    const [components] = dimensions(drawing, [core])
    expect(components!.summary).toContain('1 confirmed')
    expect(assess(components!, []).stage).toBe('Designed')
    expect(assess(components!, ['review', ' ', 'runtime']).stage).toBe('Reviewed (self-reported)')
    expect(assess(components!, ['review', 'test']).stage).toBe('Validated (self-reported)')
    expect(assess(components!, ['review', 'test', 'observation']).stage).toBe('Operationally verified (self-reported)')
    expect(block.evidence[''].origin).toBe('inferred')
  })

  it('keeps partial imports and unknowns visible alongside assumptions', () => {
    const service = node('web', 'service')
    service.evidence = { '': { origin: 'inferred', tool: 'outline import' } }
    const [components] = dimensions(model([service]), [core])
    expect(components!.summary).toContain('1 with assumptions · 1 with unknowns')
    expect(components!.details[0]?.detail).toContain('Unknown')
  })
})
