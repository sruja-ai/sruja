import { describe, expect, it } from 'vitest'
import { DIAGRAM_LEVELS, LEVEL_LABEL, belowOf } from './levels.ts'

/**
 * The level a diagram is drawn at, from C4: system context, containers, components, or none. It is
 * a property of the whole diagram, set with nothing selected, and is written in the file with the
 * diagram (spec 12). A diagram begun for a block is given the level below.
 */

describe('the levels of a diagram', () => {
  it('names the three levels, widest first', () => {
    expect(DIAGRAM_LEVELS).toEqual(['system-context', 'containers', 'components'])
    expect(LEVEL_LABEL['system-context']).toBe('System context')
    expect(LEVEL_LABEL.containers).toBe('Containers')
    expect(LEVEL_LABEL.components).toBe('Components')
  })

  it('gives a diagram begun for a block the level below', () => {
    expect(belowOf('system-context')).toBe('containers')
    expect(belowOf('containers')).toBe('components')
  })

  it('gives a diagram with no level the level of the parts of a system', () => {
    // A diagram with no level is a drawing of the whole system; the diagram begun for one of its
    // blocks is a drawing of that block's parts, which is the component level.
    expect(belowOf(undefined)).toBe('components')
  })

  it('has no level below the components', () => {
    expect(belowOf('components')).toBeUndefined()
  })
})
