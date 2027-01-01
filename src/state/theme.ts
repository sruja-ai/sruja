import type { ResolvedTheme, Theme } from './ui.ts'

/** Just the part of the browser's storage the theme needs. */
export type ThemeStorage = Pick<Storage, 'getItem'>

/** The theme kept in the browser's saved preferences, if one is kept. Malformed or unavailable storage reads as none. */
export function storedTheme(storage: ThemeStorage | null | undefined): Theme | undefined {
  if (!storage) return undefined
  try {
    const raw = storage.getItem('sruja')
    if (!raw) return undefined
    const saved: unknown = JSON.parse(raw)
    if (typeof saved !== 'object' || saved === null || Array.isArray(saved)) return undefined
    const prefs = (saved as { prefs?: unknown }).prefs
    if (typeof prefs !== 'object' || prefs === null || Array.isArray(prefs)) return undefined
    const theme = (prefs as { theme?: unknown }).theme
    return theme === 'system' || theme === 'light' || theme === 'dark' || theme === 'projector' ? theme : undefined
  } catch {
    return undefined
  }
}

/** True when the computer is set to dark. Asked of the browser, so it is false where there is none. */
export function systemPrefersDark(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches
}

/** The theme that is actually shown: the one chosen, or the computer's setting while that is "system". */
export function resolvedTheme(theme: Theme, systemDark: boolean = systemPrefersDark()): ResolvedTheme {
  if (theme !== 'system') return theme
  return systemDark ? 'dark' : 'light'
}
