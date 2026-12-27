/** The locales the pilot supports. */
export const LOCALES = ['en', 'es'] as const
export type Locale = (typeof LOCALES)[number]

export function isLocale(value: unknown): value is Locale {
  return value === 'en' || value === 'es'
}

/** Removes the one-time `lang` parameter and keeps the rest of the query. */
export function stripLang(search: string): string {
  const params = new URLSearchParams(search)
  params.delete('lang')
  const kept = params.toString()
  return kept ? `?${kept}` : ''
}
