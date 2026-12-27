import { create } from 'zustand'
import type { Locale } from './locales.ts'

/**
 * The language of the interface chrome, kept on its own: every localized surface reads it and the boot, a switch and
 * the start-up preferences set it, and it has nothing to do with the panels and selections the interface store holds —
 * which is read on shared ground no language state needs to weigh down.
 */
export type LocaleState = { locale: Locale; setLocale: (locale: Locale) => void }

export const useLocale = create<LocaleState>()((set) => ({
  locale: 'en',
  setLocale: (locale) => set({ locale }),
}))
