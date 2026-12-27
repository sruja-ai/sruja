/** The locales the pilot supports. */
export const LOCALES = ['en', 'es'] as const
export type Locale = (typeof LOCALES)[number]

export function isLocale(value: unknown): value is Locale {
  return value === 'en' || value === 'es'
}

/** Picks the supported query value first, then the stored preference, then English. */
export function resolveLocale(search: string, stored: unknown): Locale {
  const query = new URLSearchParams(search).get('lang')
  if (isLocale(query)) return query
  return isLocale(stored) ? stored : 'en'
}

/** Removes the one-time `lang` parameter and keeps the rest of the query. */
export function stripLang(search: string): string {
  const params = new URLSearchParams(search)
  params.delete('lang')
  const kept = params.toString()
  return kept ? `?${kept}` : ''
}
