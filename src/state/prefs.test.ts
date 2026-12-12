import { describe, expect, it } from 'vitest'
import { prefsOf, uiPrefsOf } from './prefs.ts'
import { useUi } from './ui.ts'

describe('the preferences kept from one visit to the next', () => {
  it('are as they are on a first visit, when nothing was kept', () => {
    expect(uiPrefsOf({})).toEqual({
      theme: 'system',
      paletteOpen: true,
      panelOpen: true,
      paletteCompact: false,
      recent: [],
      legendShown: false,
      legendInExport: true,
      miniMapShown: false,
    })
  })

  it('are read back as they were kept, the small map among them', () => {
    const kept = prefsOf({ ...useUi.getState(), theme: 'dark', legendShown: true, miniMapShown: true, recent: ['database'] })

    expect(uiPrefsOf(kept)).toMatchObject({ theme: 'dark', legendShown: true, miniMapShown: true, recent: ['database'] })
  })

  it('goes both ways for every one of them, so none is kept without being read back, or the other way round', () => {
    const names = Object.keys(uiPrefsOf({})).sort()

    expect(Object.keys(prefsOf({ ...useUi.getState(), recent: [] })).sort()).toEqual(names)
    expect(names).toHaveLength(8)
  })
})
