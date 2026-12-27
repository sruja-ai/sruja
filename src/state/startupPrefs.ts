import type { Prefs } from '../io/storage.ts'
import { bootInfo } from '../i18n/boot.ts'
import type { Locale } from '../i18n/locales.ts'
import { uiPrefsOf } from './prefs.ts'
import type { UiState } from './ui.ts'

/**
 * The preferences a page starts under: what was kept, with the language the boot resolved applied last. The boot
 * language outranks a saved one — an explicit `?lang=es` wins over a saved English and a saved Spanish stands when
 * no query asks otherwise — so applying the kept preferences alone can never undo the page's own resolution. Only
 * the page's start asks for this, so it lives apart from the preferences that saves keep reading.
 */
export function startupPrefs(
  prefs: Prefs,
  narrow = false,
): Pick<UiState, 'theme' | 'paletteOpen' | 'panelOpen' | 'panelsChosen' | 'paletteCompact' | 'recent' | 'legendInExport' | 'miniMapShown' | 'cleared' | 'author' | 'tourOffered' | 'seenDiagrams' | 'mapFolded'> & { locale: Locale } {
  return { ...uiPrefsOf(prefs, narrow), locale: bootInfo().locale }
}
