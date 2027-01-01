import { describe, expect, it } from 'vitest'
import { resolvedTheme, storedTheme } from './theme.ts'

/** A browser storage holding one saved blob under the app's key, the way pageStorage() would. */
const keeping = (blob: unknown) => ({ getItem: (key: string) => (key === 'sruja' ? JSON.stringify(blob) : null) })

describe('storedTheme', () => {
  // The deployment check page has no app to set the theme: it takes the one the editor would show, so going
  // from the editor to the check and back is not a change of colour.
  it('is the theme kept in the saved preferences', () => {
    expect(storedTheme(keeping({ version: 3, open: 'root', prefs: { theme: 'dark' }, diagrams: [] }))).toBe('dark')
    expect(storedTheme(keeping({ prefs: { theme: 'projector' } }))).toBe('projector')
  })

  it('reads as none where nothing is kept, where storage is unavailable, or where what is kept is damaged', () => {
    expect(storedTheme(null)).toBeUndefined()
    expect(storedTheme({ getItem: () => null })).toBeUndefined()
    expect(storedTheme(keeping({ prefs: {} }))).toBeUndefined()
    expect(storedTheme(keeping({ prefs: { theme: 'mint' } }))).toBeUndefined()
    expect(storedTheme(keeping([1, 2]))).toBeUndefined()
    expect(storedTheme({ getItem: () => '{not json' })).toBeUndefined()
  })
})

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
