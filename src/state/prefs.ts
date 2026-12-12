import type { Prefs } from '../io/storage.ts'
import type { UiState } from './ui.ts'

/*
 * What the app keeps about the person using it, from one visit to the next: how it looks and which panels were open.
 * None of it belongs in a diagram, so it is kept apart from the diagrams and read back the same way.
 */

/** What is kept of the interface between visits. */
export function prefsOf(ui: UiState): Prefs {
  return {
    theme: ui.theme,
    paletteOpen: ui.paletteOpen,
    panelOpen: ui.panelOpen,
    paletteCompact: ui.paletteCompact,
    recent: ui.recent,
    legendShown: ui.legendShown,
    legendInExport: ui.legendInExport,
    miniMapShown: ui.miniMapShown,
  }
}

/** The interface as it was kept, with what each setting is on a first visit. */
export function uiPrefsOf(prefs: Prefs): Pick<UiState, 'theme' | 'paletteOpen' | 'panelOpen' | 'paletteCompact' | 'recent' | 'legendShown' | 'legendInExport' | 'miniMapShown'> {
  return {
    theme: prefs.theme ?? 'system',
    paletteOpen: prefs.paletteOpen ?? true,
    panelOpen: prefs.panelOpen ?? true,
    paletteCompact: prefs.paletteCompact ?? false,
    recent: prefs.recent ?? [],
    legendShown: prefs.legendShown ?? false,
    legendInExport: prefs.legendInExport ?? true,
    miniMapShown: prefs.miniMapShown ?? false,
  }
}
