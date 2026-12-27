import { useCallback } from 'react'
import { translate, type Translate } from './catalog.ts'
import { useLocale } from './localeStore.ts'

/** The installed translator for the active locale. Components using it re-render when the language changes. */
export function useT(): Translate {
  const locale = useLocale((state) => state.locale)
  return useCallback<Translate>((key, values) => translate(locale, key, values), [locale])
}
