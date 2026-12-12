import type { ResolvedTheme, Theme } from './ui.ts'

/** True when the computer is set to dark. Asked of the browser, so it is false where there is none. */
export function systemPrefersDark(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches
}

/** The theme that is actually shown: the one chosen, or the computer's setting while that is "system". */
export function resolvedTheme(theme: Theme, systemDark: boolean = systemPrefersDark()): ResolvedTheme {
  if (theme !== 'system') return theme
  return systemDark ? 'dark' : 'light'
}
