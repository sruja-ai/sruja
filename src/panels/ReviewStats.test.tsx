import { describe, expect, it } from 'vitest'

describe('the counted questions at the foot', () => {
  it('reads the kept diagrams when they are asked for, and not on every change of the drawing', () => {
    const [findings] = Object.values(import.meta.glob<string>('./ReviewStats.tsx', { eager: true, query: '?raw', import: 'default' }))

    // The read stands behind the fold's own toggle, not in the body of the review.
    expect(findings).toMatch(/const toggle = \(\) => \{[\s\S]{0,200}setDiagrams\(loadSaved/)
    expect(findings).not.toMatch(/const diagrams = loadSaved\(\)/)
  })
})
