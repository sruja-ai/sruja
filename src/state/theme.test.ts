import { describe, expect, it } from 'vitest'
import { resolvedTheme } from './theme.ts'

describe('resolvedTheme', () => {
  it('follows the computer while the theme is "system"', () => {
    expect(resolvedTheme('system', true)).toBe('dark')
    expect(resolvedTheme('system', false)).toBe('light')
  })

  it('is the theme chosen, for each of the others', () => {
    expect(resolvedTheme('light', true)).toBe('light')
    expect(resolvedTheme('dark', false)).toBe('dark')
    expect(resolvedTheme('projector', true)).toBe('projector')
  })
})
