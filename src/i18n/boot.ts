import { loadCatalog, translate } from './catalog.ts'
import { isLocale, type Locale } from './locales.ts'
import { useUi } from '../state/ui.ts'

/** Just the part of the browser's storage the locale needs. */
export type LocaleStorage = Pick<Storage, 'getItem'> & Partial<Pick<Storage, 'setItem'>>

type Boot = { locale: Locale; fromQuery: boolean }

let currentBoot: Boot = { locale: 'en', fromQuery: false }

/** The locale and one-time query request the page resolved before the app mounted. */
export function bootInfo(): Boot {
  return currentBoot
}

/** Remembers what the page decided before React mounted, so restore cannot overwrite it. */
export function rememberBoot(boot: Boot): void {
  currentBoot = boot
}

/** The supported locale a `?lang=` query asks for, if any. Unsupported values are ignored. */
export function queryLocale(search: string): Locale | null {
  const asked = new URLSearchParams(search).get('lang')
  return isLocale(asked) ? asked : null
}

/** The explicit locale kept in the browser's saved preferences. Malformed or unavailable storage reads as none. */
export function storedLocale(storage: LocaleStorage | null | undefined): Locale | undefined {
  if (!storage) return undefined
  try {
    const raw = storage.getItem('sruja')
    if (!raw) return undefined
    const saved: unknown = JSON.parse(raw)
    if (typeof saved !== 'object' || saved === null || Array.isArray(saved)) return undefined
    const prefs = (saved as { prefs?: unknown }).prefs
    if (typeof prefs !== 'object' || prefs === null || Array.isArray(prefs)) return undefined
    const locale = (prefs as { locale?: unknown }).locale
    return isLocale(locale) ? locale : undefined
  } catch {
    return undefined
  }
}

/** Resolves the boot locale with the same precedence as the static shell: supported query, stored preference, English. */
export function resolveBoot(search: string, storage: LocaleStorage | null | undefined): Boot {
  const asked = queryLocale(search)
  return { locale: asked ?? storedLocale(storage) ?? 'en', fromQuery: asked !== null }
}

/** Keeps an explicit boot choice in the existing `prefs` object without touching diagrams or exports. */
export function persistLocalePref(storage: Pick<Storage, 'getItem' | 'setItem'> | null | undefined, locale: Locale): boolean {
  if (!storage) return false
  try {
    const raw = storage.getItem('sruja')
    if (raw === null) return false
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return false
    const record = parsed as { prefs?: unknown }
    const prefs =
      typeof record.prefs === 'object' && record.prefs !== null && !Array.isArray(record.prefs)
        ? (record.prefs as Record<string, unknown>)
        : {}
    record.prefs = { ...prefs, locale }
    storage.setItem('sruja', JSON.stringify(record))
    return true
  } catch {
    return false
  }
}

export type LocaleSwitchDeps = {
  load?: (locale: Locale) => Promise<void>
  apply?: (locale: Locale) => void
  notify?: (tone: 'info' | 'error', message: string) => void
}

/**
 * Switches the interface to another locale. The catalog loads first; a load that does not arrive leaves the current
 * locale and address untouched and says so in the current language. A successful switch changes only
 * the browser preference and document language, never the URL.
 */
export async function switchLocale(locale: Locale, deps: LocaleSwitchDeps = {}): Promise<boolean> {
  const load = deps.load ?? loadCatalog
  const apply =
    deps.apply ??
    ((next: Locale) => {
      useUi.getState().setLocale(next)
      if (typeof document !== 'undefined' && document.documentElement) document.documentElement.lang = next
    })
  const notify = deps.notify ?? ((tone: 'info' | 'error', message: string) => useUi.getState().toast(tone, message))
  const current = useUi.getState().locale
  if (locale === current) return true
  try {
    await load(locale)
  } catch {
    notify('error', translate(current, 'language.notChanged'))
    return false
  }
  apply(locale)
  notify('info', translate(locale, 'language.switched'))
  return true
}
