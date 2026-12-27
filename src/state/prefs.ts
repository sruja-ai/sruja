import type { Prefs } from '../io/storage.ts'
import { bootInfo } from '../i18n/boot.ts'
import { isLocale } from '../i18n/locales.ts'
import type { UiState } from './ui.ts'

/*
 * What the app keeps about the person using it, from one visit to the next: how it looks and which panels were open.
 * None of it belongs in a diagram, so it is kept apart from the diagrams and read back the same way.
 */

/** What is kept of the interface between visits. A panel the person has not shown or hidden by hand is not kept, so that it goes on following the window. */
export function prefsOf(ui: UiState): Prefs {
  return {
    theme: ui.theme,
    locale: ui.locale,
    paletteOpen: ui.panelsChosen.palette ? ui.paletteOpen : undefined,
    panelOpen: ui.panelsChosen.panel ? ui.panelOpen : undefined,
    paletteCompact: ui.paletteCompact,
    recent: ui.recent,
    legendInExport: ui.legendInExport,
    miniMapShown: ui.miniMapShown,
    cleared: ui.cleared,
    author: ui.author === '' ? undefined : ui.author,
    tourOffered: ui.tourOffered || undefined,
    seenDiagrams: ui.seenDiagrams.length > 0 ? ui.seenDiagrams : undefined,
    mapFolded: Object.keys(ui.mapFolded).length > 0 ? ui.mapFolded : undefined,
  }
}

/** The folded rows of each system's map, as they were kept. Anything that is not names under a system id reads as none kept. */
function mapFoldedOf(value: unknown): Record<string, string[]> {
  if (typeof value !== 'object' || value === null) return {}
  const folded: Record<string, string[]> = {}
  for (const [systemId, ids] of Object.entries(value)) {
    if (Array.isArray(ids)) folded[systemId] = ids.filter((id): id is string => typeof id === 'string')
  }
  return folded
}

/**
 * The interface as it was kept, with what each setting is on a first visit. A panel nothing is kept of follows the
 * window: shown where it is wide (`narrow` false), and put away where it is too narrow for both beside the canvas.
 */
export function uiPrefsOf(
  prefs: Prefs,
  narrow = false,
): Pick<UiState, 'theme' | 'locale' | 'paletteOpen' | 'panelOpen' | 'panelsChosen' | 'paletteCompact' | 'recent' | 'legendInExport' | 'miniMapShown' | 'cleared' | 'author' | 'tourOffered' | 'seenDiagrams' | 'mapFolded'> {
  return {
    theme: prefs.theme ?? 'system',
    locale: isLocale(prefs.locale) ? prefs.locale : 'en',
    paletteOpen: prefs.paletteOpen ?? !narrow,
    panelOpen: prefs.panelOpen ?? !narrow,
    panelsChosen: { palette: prefs.paletteOpen !== undefined, panel: prefs.panelOpen !== undefined },
    paletteCompact: prefs.paletteCompact ?? false,
    recent: prefs.recent ?? [],
    legendInExport: prefs.legendInExport ?? true,
    miniMapShown: prefs.miniMapShown ?? false,
    // A list damaged in storage holds only what can be a name: the rest is left out.
    cleared: Array.isArray(prefs.cleared) ? prefs.cleared.filter((id): id is string => typeof id === 'string') : [],
    author: prefs.author ?? '',
    tourOffered: prefs.tourOffered ?? false,
    seenDiagrams: Array.isArray(prefs.seenDiagrams) ? prefs.seenDiagrams.filter((id): id is string => typeof id === 'string') : [],
    mapFolded: mapFoldedOf(prefs.mapFolded),
  }
}

/**
 * The preferences a page starts under: what was kept, with the language the boot resolved applied last. The boot
 * language outranks a saved one — an explicit `?lang=es` wins over a saved English and a saved Spanish stands when
 * no query asks otherwise — so applying the kept preferences alone can never undo the page's own resolution.
 */
export function startupPrefs(
  prefs: Prefs,
  narrow = false,
): Pick<UiState, 'theme' | 'locale' | 'paletteOpen' | 'panelOpen' | 'panelsChosen' | 'paletteCompact' | 'recent' | 'legendInExport' | 'miniMapShown' | 'cleared' | 'author' | 'tourOffered' | 'seenDiagrams' | 'mapFolded'> {
  return { ...uiPrefsOf(prefs, narrow), locale: bootInfo().locale }
}
